import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from "vitest";

vi.hoisted(() => {
    process.env.ENABLED_MODULES = "core,finance,carRental";
});

import {connectTestDatabase, disconnectTestDatabase} from "@coreModule/_tests/testDatabase";
import mongoose from "mongoose";
import {ObjectId} from "mongodb";
import {withTenant} from "@coreModule/utilities/endpoints/tenantScope";
import {clearPortalProviders, getPortalProvider} from "@coreModule/domain/portal/portalProviderRegistry";
import type {PortalBrowseParams, PortalNewSinceContext} from "@coreModule/domain/portal/portalProvider.types";
import {registerRentalPortalProvider} from "@carRentalModule/domain/portal/rentalPortalProvider";

/*
 * D214: the portal lists cars, one list: each car rented on its own (D198), and each model a class is booked with
 * ("Fiat Panda" of Compact, at the class's price; its page warns it may be a similar car). "New since" (D178, P23.7) and a
 * page's item (D181) speak the same list.
 */

const rental = new ObjectId();
const since = new Date("2026-11-01T00:00:00Z");
const classes = {suv: new ObjectId(), compact: new ObjectId(), old: new ObjectId(), hidden: new ObjectId()};
const bmw = new ObjectId();
const pandaId = `${classes.compact.toString()}~fiat~panda`;

function provider() {
    const found = getPortalProvider("carRental");
    if (!found?.newSince || !found.itemAt) throw new Error("the car rental section must answer newSince and itemAt");
    return {...found, newSince: found.newSince, itemAt: found.itemAt};
}

const newSince = (fields: Partial<PortalNewSinceContext> = {}) =>
    withTenant(rental, () => provider().newSince({kind: "vehicle", scope: {companyId: rental}, companyIds: [rental], filters: {}, since, limit: 10, languageCode: "en-US", ...fields}));

const browse = (fields: Partial<PortalBrowseParams> = {}) =>
    withTenant(rental, () => provider().browse({kind: "vehicle", scope: {companyId: rental}, companyIds: [rental], filters: {}, skip: 0, limit: 20, languageCode: "en-US", ...fields}));

beforeAll(async () => {
    await connectTestDatabase();
    registerRentalPortalProvider();
}, 120000);

afterAll(async () => {
    clearPortalProviders();
    await disconnectTestDatabase();
});

beforeEach(async () => {
    const db = mongoose.connection.db!;
    for (const collection of await db.collections()) await collection.deleteMany({});
    await db.collection("companies").insertOne({_id: rental, name: "Adria Wheels", siteSlug: "adria", isActive: true, modules: ["core", "finance", "carRental"], deletedAt: null});
    const euro = new ObjectId();
    await db.collection("currencies").insertOne({_id: euro, name: "Euro", abbreviation: "EUR", symbol: "€", decimalPlaces: 2});
    await mongoose.model("CarRentalConfig").collection.insertOne({company: rental, currency: euro, deletedAt: null});
    const category = (_id: ObjectId, name: string, createdAt: Date, extra: Record<string, unknown> = {}) => ({
        _id, company: rental, name, slug: name.toLowerCase(), seats: 5, transmission: "automatic", dailyRate: 40, isPublic: true, deletedAt: null, createdAt, ...extra,
    });
    await db.collection("vehiclecategories").insertMany([
        category(classes.suv, "SUV", new Date("2026-11-03T00:00:00Z"), {seats: 7, dailyRate: 70}),
        category(classes.compact, "Compact", new Date("2026-11-02T00:00:00Z"), {transmission: "manual", dailyRate: 35}),
        category(classes.old, "Classic", new Date("2026-10-01T00:00:00Z")),
        category(classes.hidden, "Staff only", new Date("2026-11-04T00:00:00Z"), {isPublic: false}),
    ]);
    const car = (categoryId: ObjectId, make: string, model: string, extra: Record<string, unknown> = {}) => ({
        _id: new ObjectId(), company: rental, category: categoryId, make, model, plate: `P-${new ObjectId().toString().slice(-6)}`, status: "active", deletedAt: null, createdAt: since, ...extra,
    });
    await db.collection("vehicles").insertMany([
        car(classes.suv, "Toyota", "RAV4"),
        car(classes.compact, "Fiat", "Panda"),
        car(classes.compact, "Fiat", "Panda"),
        car(classes.old, "Lada", "Niva"),
        car(classes.hidden, "Opel", "Corsa"),
        // Rented on its own at its own price, in the Compact group (D198).
        car(classes.compact, "BMW", "5 Series", {_id: bmw, listedAlone: true, dailyRate: 150, createdAt: new Date("2026-11-05T00:00:00Z")}),
        // Not in service: never a model to show.
        car(classes.suv, "Kia", "Sportage", {status: "inactive"}),
    ]);
});

describe("one list of cars (D214)", () => {
    it("lists the exact car and every model of the public classes, the models at their class's price", async () => {
        const all = await browse({sort: "priceAsc"});
        expect(all.items.map((item) => [item.title, item.price?.amount])).toEqual([
            ["Fiat Panda", 35], ["Lada Niva", 40], ["Toyota RAV4", 70], ["BMW 5 Series", 150],
        ]);
        expect(all.items.every((item) => item.kind === "vehicle")).toBe(true);
        expect(all.items[0]).toEqual(expect.objectContaining({
            id: pandaId,
            subtitle: expect.stringMatching(/^Compact · /),
            path: "/categories/compact?model=Fiat+Panda",
            price: {amount: 35, currency: "EUR", per: "day"},
        }));
    });

    it("finds a model by its name or its class's, and applies the car filters and the price range", async () => {
        expect((await browse({query: "panda"})).items.map((item) => item.title)).toEqual(["Fiat Panda"]);
        expect((await browse({query: "suv"})).items.map((item) => item.title)).toEqual(["Toyota RAV4"]);
        expect((await browse({filters: {transmission: "manual"}})).items.map((item) => item.title).sort()).toEqual(["BMW 5 Series", "Fiat Panda"]);
        expect((await browse({priceMin: 50, priceMax: 100})).items.map((item) => item.title)).toEqual(["Toyota RAV4"]);
    });
});

describe("cars new since a date (P23.7)", () => {
    it("lists the cars and the models of the classes added after the date, newest first, with the saved car filters", async () => {
        const all = await newSince();
        expect(all.items.map((item) => item.title)).toEqual(["BMW 5 Series", "Toyota RAV4", "Fiat Panda"]);
        expect((await newSince({filters: {transmission: "automatic"}})).items.map((item) => item.title)).toEqual(["Toyota RAV4"]);
        expect((await newSince({query: "rav"})).items.map((item) => item.title)).toEqual(["Toyota RAV4"]);
    });

    it("ignores a saved trip's dates: a car is new whatever the days asked for", async () => {
        const withTrip = await newSince({filters: {pickupDate: "2026-12-01", pickupTime: "10:00", returnDate: "2026-12-03", returnTime: "10:00"}});
        expect(withTrip.items.map((item) => item.title)).toEqual(["BMW 5 Series", "Toyota RAV4", "Fiat Panda"]);
    });

    it("shows the cars and models a person keeps as listed now, old ones included, but not hidden ones", async () => {
        const oldModel = `${classes.old.toString()}~lada~niva`;
        const hiddenModel = `${classes.hidden.toString()}~opel~corsa`;
        const kept = await newSince({since: new Date(0), ids: [bmw.toString(), pandaId, oldModel, hiddenModel]});
        expect(kept.items.map((item) => item.id).sort()).toEqual([bmw.toString(), oldModel, pandaId].sort());
    });
});

describe("a car's page (D181)", () => {
    it("finds the class, the model or the exact car its page names, and nothing for a hidden class or another page", async () => {
        const at = (path: string) => withTenant(rental, () => provider().itemAt({scope: {companyId: rental}, companyId: rental, path, languageCode: "en-US"}));
        expect(provider().sitePath).toBe("car-rental");
        expect(await at("/categories/suv")).toMatchObject({schemaType: "Product", item: {title: "SUV", path: "/categories/suv"}});
        expect((await at(`/categories/${classes.compact.toString()}?pickupDate=2026-12-01`))?.item.title).toBe("Compact");
        expect(await at("/categories/compact?model=Fiat+Panda")).toMatchObject({item: {id: pandaId, title: "Fiat Panda", subtitle: expect.stringMatching(/^Compact · /)}});
        expect((await at(`/cars/${bmw.toString()}`))?.item.title).toBe("BMW 5 Series");
        expect(await at("/categories/staff%20only")).toBeUndefined();
        expect(await at("/search")).toBeUndefined();
    });
});
