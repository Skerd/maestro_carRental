import * as path from "path";
import {applyPlaceholders, loadEmailStrings} from "@coreModule/utilities/emails/emailLocale";
import type {ObjectId} from "mongodb";
import {registerPortalProvider} from "@coreModule/domain/portal/portalProviderRegistry";
import type {PortalBrowseParams, PortalNewSinceContext} from "@coreModule/domain/portal/portalProvider.types";
import {catalogItems, catalogRating, configCurrencies, filterValue, idClause, itemPagePath, newSinceClause, priceRange, samePriceCurrencyCompanies, slugOrIdClause} from "@coreModule/domain/portal/portalCatalog";
import {effectiveVehicleRates, vehicleListingTitle} from "armonia/src/modules/carRental/helpers/vehicleRates";
import type {IVehicle} from "@carRentalModule/database/schemas/vehicle/vehicle";
import {vehicleService} from "@carRentalModule/database/schemas/vehicle/vehicle.service";
import {classCars, classModels, freeExactCars} from "@carRentalModule/utilities/services/rentalStorefrontCars";
import type {PortalCatalogItem} from "armonia/src/modules/core/api/portal/public/portal/portal.dto";
import type {RentalStorefrontModel} from "armonia/src/modules/carRental/api/carRental/public/rentalStorefront/rentalStorefront.response.types";
import {nestedEntityToRef} from "@coreModule/utilities/mappers/common.mapper";
import {rentalReviewService} from "@carRentalModule/database/schemas/rentalReview/rentalReview.service";
import {addressCitiesByCompany, portalListedCompanyIds, type PortalScope} from "@coreModule/utilities/marketing/portalCompanies";
import {escapeRegex} from "@coreModule/utilities/helpers";
import {publicMediaUrl} from "@coreModule/utilities/media/publicMediaUrl";
import {rentalPortalTripSchema} from "armonia/src/modules/carRental/api/carRental/public/rentalPortal/rentalPortal.form.validators";
import type {RentalPortalTripType} from "armonia/src/modules/carRental/api/carRental/public/rentalPortal/rentalPortal.forms";
import CarRentalConfig from "@carRentalModule/database/schemas/carRentalConfig/carRentalConfig";
import RentalLocation from "@carRentalModule/database/schemas/rentalLocation/rentalLocation";
import {type IVehicleCategory} from "@carRentalModule/database/schemas/vehicleCategory/vehicleCategory";
import {resolveRentalTrip} from "@carRentalModule/utilities/services/rentalTrip";
import {busyUntil, freeVehiclesInCategory} from "@carRentalModule/utilities/services/rentalAvailability";
import {quoteTrip} from "@carRentalModule/workflows/rentalReservationService";
import {currencyOf} from "@carRentalModule/api/carRental/public/rentalStorefront";

import {vehicleCategoryService} from "@carRentalModule/database/schemas/vehicleCategory/vehicleCategory.service";
import {carRentalConfigService} from "@carRentalModule/database/schemas/carRentalConfig/carRentalConfig.service";

const PORTAL_LOCALES = path.join(__dirname, "..", "..", "utilities", "emails", "static", "locales");

/** What sets one class apart in the catalog, in the visitor's language: "5 seats · Automatic". */
function classSubtitle(category: {seats: number; transmission: "manual" | "automatic"}, languageCode: string): string {
    const words = loadEmailStrings(["rentalPortal"], languageCode, PORTAL_LOCALES);
    return [applyPlaceholders(words.seats, {count: String(category.seats)}), words[category.transmission]].join(" · ");
}
import {rentalLocationService} from "@carRentalModule/database/schemas/rentalLocation/rentalLocation.service";
import {notHiddenByPlatform} from "@coreModule/database/plugins/platformHiddenPlugin";
/** Rental companies taking public bookings (and on the apex, opted in to the portal). */
export function rentalPortalCompanyIds(scope: PortalScope) {
    return portalListedCompanyIds("carRental", {
        configModel: CarRentalConfig,
        configFilter: {publicBookingEnabled: true},
        listedOn: {listedOnPortal: true},
    }, scope);
}

/** Companies searched for a trip at once: each runs a full availability search. */
const TRIP_COMPANIES_MAX = 20;

const CATEGORY_SORTS = {newest: {createdAt: -1}, priceAsc: {dailyRate: 1}, priceDesc: {dailyRate: -1}} as const;

/** Public categories of these companies matching the query and the car filters (`f.transmission`, `f.fuel`, `f.seats`). */
function categoryClause({companyIds, query, filters}: PortalBrowseParams): Record<string, unknown> {
    // A class the platform hid after a report is gone from every portal list and page (D191).
    const clause: Record<string, unknown> = {company: {$in: companyIds}, isPublic: true, ...notHiddenByPlatform(), deletedAt: null};
    if (query) clause.name = {$regex: escapeRegex(query), $options: "i"};
    const transmission = filterValue(filters, "transmission");
    if (transmission) clause.transmission = transmission;
    const fuel = filterValue(filters, "fuel");
    if (fuel) clause.fuelType = fuel;
    const seats = Number(filterValue(filters, "seats"));
    if (seats > 0) clause.seats = {$gte: seats};
    return clause;
}

/**
 * A class's own card at its daily rate: what a class page names (D181) when it names no model. The portal's lists show
 * the class's models instead (D214). `narrowing` picks the class.
 */
async function browseCategories(params: PortalBrowseParams, narrowing: Record<string, unknown> = {}) {
    const currencies = await configCurrencies(CarRentalConfig, params.companyIds);
    // Daily rates are compared only between companies charging in one currency. A group that only heads its cars
    // rented on their own is not a class to book (D198): its cars are the "vehicle" kind.
    const clause: Record<string, unknown> = {...categoryClause({...params, companyIds: samePriceCurrencyCompanies(params.companyIds, currencies, params)}), soldAsClass: {$ne: false}, ...narrowing};
    const price = priceRange(params.priceMin, params.priceMax);
    if (price) clause.dailyRate = price;
    const [categories, total] = await Promise.all([
        vehicleCategoryService.findPortalCards(clause, CATEGORY_SORTS[params.sort ?? "newest"], params.skip, params.limit),
        vehicleCategoryService.count(clause),
    ]);
    const ratings = await rentalReviewService.publishedRatingsByCategory(params.companyIds);
    const items = await catalogItems(categories, (category) => {
        const currency = currencies.get(category.company.toString());
        const rating = ratings.get(category._id.toString());
        return {
            kind: "vehicleCategory",
            id: category._id.toString(),
            title: category.name,
            subtitle: classSubtitle(category, params.languageCode),
            image: publicMediaUrl(category.images?.[0]),
            ...(currency ? {price: {amount: category.dailyRate, currency, per: "day" as const}} : {}),
            ...catalogRating(rating?.average, rating?.count),
            section: "carRental",
            // The class's web address, like the rental site's own links (the id still opens it).
            path: `/categories/${category.slug || category._id.toString()}`,
        };
    });
    return {items, total};
}

type AvailableCar = {company: ObjectId; category: IVehicleCategory; total: number; currency: string; city?: string; tripQuery: string; freeIds: Set<string>};

/**
 * The company's cars free for the trip, at the first of its pickup locations in `city`
 * where the trip works (opening hours, lead time, length), each priced for the whole trip.
 */
async function availableInCompany(companyId: ObjectId, trip: RentalPortalTripType, params: PortalBrowseParams): Promise<AvailableCar[]> {
    const config = await carRentalConfigService.findOne({company: companyId, deletedAt: null}, {});
    if (!config) return [];
    // A company that has not set its currency cannot price a trip; it is left out rather than failing the whole search.
    const currency = await currencyOf(config, params.languageCode).catch(() => null);
    if (!currency) return [];
    const where = params.city?.toLowerCase();
    const locations = (await rentalLocationService.findPortalLocations(companyId))
        .filter((location) => !where || (location.address?.city?.name ?? "").toLowerCase().includes(where));
    for (const location of locations) {
        const id = location._id.toString();
        let resolved;
        try {
            resolved = await resolveRentalTrip({...trip, pickupLocation: id, returnLocation: id}, config, {companyId, languageCode: params.languageCode, online: true});
        } catch {
            continue;
        }
        const categories = await vehicleCategoryService.find({...categoryClause(params), soldAsClass: {$ne: false}, company: companyId}, {}, undefined, undefined, {sortOrder: 1, name: 1});
        const end = busyUntil(resolved.returnAt, config.turnaroundBufferMinutes);
        const now = new Date();
        const tripQuery = new URLSearchParams({pickupLocation: id, returnLocation: id, ...trip}).toString();
        const cars = await Promise.all(categories.map(async (category): Promise<AvailableCar | null> => {
            const free = await freeVehiclesInCategory({companyId, categoryId: category._id, start: resolved.pickupAt, end, now});
            if (free.length === 0) return null;
            const total = quoteTrip(config, category, [], resolved, {languageCode: params.languageCode}).grandTotal;
            return {company: companyId, category, total, currency: currency.abbreviation, city: location.address?.city?.name, tripQuery, freeIds: new Set(free.map(String))};
        }));
        const available = cars.filter((car): car is AvailableCar => car !== null);
        if (available.length > 0) return available;
    }
    return [];
}

/** At most this many cars rented on their own are read per browse: their price depends on their group, so they are sorted in memory. */
const CARS_MAX = 2000;

/** A car rented on its own as its card names it: year and colour, then its group's seats and gearbox. */
function carSubtitle(car: IVehicle, group: IVehicleCategory, languageCode: string): string {
    const specs = {seats: car.seats ?? group.seats, transmission: car.transmission ?? group.transmission};
    // The colour is a code (D199), named in the visitor's language.
    const color = car.color ? loadEmailStrings(["rentalPortal"], languageCode, PORTAL_LOCALES)[`color_${car.color}`] ?? "" : "";
    return [car.year ? String(car.year) : "", color, classSubtitle(specs, languageCode)].filter(Boolean).join(" · ");
}

/** The photo a car's card shows: its listing photo, else its group's (never its own photos, which show the plate). */
function carImage(car: IVehicle, group: IVehicleCategory) {
    return publicMediaUrl(car.listingImages?.[0] ?? group.images?.[0]);
}

/**
 * The cars rented on their own (D198) in the public groups matching the car filters, with the query on the car's
 * name, make and model. `narrowing` applies to the cars (a "new since" ask, an item page).
 */
async function listedCars(params: PortalBrowseParams, companyIds: ObjectId[], narrowing: Record<string, unknown>) {
    const groups = await vehicleCategoryService.find(categoryClause({...params, query: undefined, companyIds}), {}, undefined, undefined, {sortOrder: 1, name: 1});
    const groupById = new Map(groups.map((group) => [String(group._id), group]));
    const clause: Record<string, unknown> = {
        company: {$in: companyIds},
        listedAlone: true,
        status: "active",
        deletedAt: null,
        ...notHiddenByPlatform(),
        category: {$in: groups.map((group) => group._id)},
        ...narrowing,
    };
    if (params.query) {
        const pattern = {$regex: escapeRegex(params.query), $options: "i"};
        clause.$or = [{listingTitle: pattern}, {make: pattern}, {model: pattern}];
    }
    const cars = await vehicleService.find(clause, {}, undefined, undefined, {createdAt: -1}, CARS_MAX);
    return cars.flatMap((car) => {
        const group = groupById.get(String(nestedEntityToRef(car.category)));
        return group ? [{car, group, company: nestedEntityToRef(car.company)!, dailyRate: effectiveVehicleRates(group, car).dailyRate}] : [];
    });
}

/** Without dates: the cars rented on their own at their day price; each opens its page on the company's rental site. */
async function browseCars(params: PortalBrowseParams, narrowing: Record<string, unknown> = {}) {
    const currencies = await configCurrencies(CarRentalConfig, params.companyIds);
    return pageOf(await exactRows(params, samePriceCurrencyCompanies(params.companyIds, currencies, params), currencies, narrowing), params);
}

/** With dates: one company's cars rented on their own free for the trip, at a pickup location in `city`, priced for it. */
async function exactTripRows(companyId: ObjectId, trip: RentalPortalTripType, params: PortalBrowseParams): Promise<CarRow[]> {
    const config = await carRentalConfigService.findOne({company: companyId, deletedAt: null}, {});
    const currency = config ? await currencyOf(config, params.languageCode).catch(() => null) : null;
    if (!config || !currency) return [];
    const rows = await listedCars(params, [companyId], {});
    if (!rows.length) return [];
    const where = params.city?.toLowerCase();
    const locations = (await rentalLocationService.findPortalLocations(companyId))
        .filter((location) => !where || (location.address?.city?.name ?? "").toLowerCase().includes(where));
    const placed = new Set<string>();
    const found: CarRow[] = [];
    for (const location of locations) {
        const id = location._id.toString();
        let resolved;
        try {
            resolved = await resolveRentalTrip({...trip, pickupLocation: id, returnLocation: id}, config, {companyId, languageCode: params.languageCode, online: true});
        } catch {
            continue;
        }
        const free = await freeExactCars({
            companyId,
            config,
            cars: rows.map((row) => row.car).filter((car) => !placed.has(String(car._id))),
            categories: new Map(rows.map((row) => [String(row.group._id), row.group])),
            trip: resolved,
            end: busyUntil(resolved.returnAt, config.turnaroundBufferMinutes),
            now: new Date(),
            languageCode: params.languageCode,
        });
        const tripQuery = new URLSearchParams({pickupLocation: id, returnLocation: id, ...trip}).toString();
        for (const {car, category, carTransfer} of free) {
            placed.add(String(car._id));
            const total = quoteTrip(config, category, [], resolved, {languageCode: params.languageCode, exactVehicle: car, carTransfer}).grandTotal;
            found.push({
                company: companyId,
                currency: currency.abbreviation,
                price: total,
                created: car.createdAt?.getTime() ?? 0,
                item: {
                    kind: "vehicle",
                    id: car._id.toString(),
                    title: vehicleListingTitle(car),
                    subtitle: carSubtitle(car, category, params.languageCode),
                    image: carImage(car, category),
                    price: {amount: total, currency: currency.abbreviation},
                    city: location.address?.city?.name,
                    section: "carRental",
                    path: `/cars/${car._id.toString()}?${tripQuery}`,
                },
            });
        }
    }
    return found;
}

/**
 * One car in the merged list (D214): a car rented on its own, or a model a class is booked with. `price` sorts and
 * filters (a day price without dates, the trip's total with them); `created` orders "newest".
 */
type CarRow = {company: ObjectId; currency?: string; price: number; created: number; item: Omit<PortalCatalogItem, "company">};

/** "Fiat Panda" of a class (D214): booked as the class; its page, not the card, warns the car may be a similar one. */
function modelItem(model: RentalStorefrontModel, category: IVehicleCategory, languageCode: string, price: PortalCatalogItem["price"], extra: {city?: string; tripQuery?: string; rating?: ReturnType<typeof catalogRating>} = {}): Omit<PortalCatalogItem, "company"> {
    const page = `/categories/${category.slug || category._id.toString()}`;
    const query = [new URLSearchParams({model: model.title}).toString(), extra.tripQuery].filter(Boolean).join("&");
    return {
        kind: "vehicle",
        id: `${category._id.toString()}~${model.make}~${model.model}`.toLowerCase(),
        title: model.title,
        subtitle: [category.name, classSubtitle(category, languageCode)].join(" · "),
        ...(model.image ? {image: model.image} : {}),
        ...(price ? {price} : {}),
        ...(extra.city ? {city: extra.city} : {}),
        ...(extra.rating ?? {}),
        section: "carRental",
        path: `${page}?${query}`,
    };
}

/** Without dates: the classes' models at their class's day price, matching the query on the model or the class. */
async function modelRows(params: PortalBrowseParams, companyIds: ObjectId[], currencies: Map<string, string>, narrowing: Record<string, unknown>): Promise<CarRow[]> {
    const clause: Record<string, unknown> = {...categoryClause({...params, query: undefined, companyIds}), soldAsClass: {$ne: false}, ...narrowing};
    const price = priceRange(params.priceMin, params.priceMax);
    if (price) clause.dailyRate = price;
    const classes = await vehicleCategoryService.find(clause, {}, undefined, undefined, {sortOrder: 1, name: 1});
    const [cars, ratings] = await Promise.all([classCars(companyIds, classes), rentalReviewService.publishedRatingsByCategory(companyIds)]);
    const query = params.query?.toLowerCase();
    return classes.flatMap((category) => {
        const company = nestedEntityToRef(category.company)!;
        const currency = currencies.get(company.toString());
        const rating = ratings.get(category._id.toString());
        return classModels(category, cars)
            .filter((model) => !query || model.title.toLowerCase().includes(query) || category.name.toLowerCase().includes(query))
            .map((model) => ({
                company,
                price: category.dailyRate,
                created: category.createdAt?.getTime() ?? 0,
                item: modelItem(model, category, params.languageCode, currency ? {amount: category.dailyRate, currency, per: "day"} : undefined, {rating: catalogRating(rating?.average, rating?.count)}),
            }));
    });
}

/** Without dates: the cars rented on their own at their day price. */
async function exactRows(params: PortalBrowseParams, companyIds: ObjectId[], currencies: Map<string, string>, narrowing: Record<string, unknown>): Promise<CarRow[]> {
    const rows = (await listedCars(params, companyIds, narrowing))
        .filter((row) => (params.priceMin == null || row.dailyRate >= params.priceMin) && (params.priceMax == null || row.dailyRate <= params.priceMax));
    return rows.map(({car, group, company, dailyRate}) => {
        const currency = currencies.get(company.toString());
        return {
            company,
            price: dailyRate,
            created: car.createdAt?.getTime() ?? 0,
            item: {
                kind: "vehicle",
                id: car._id.toString(),
                title: vehicleListingTitle(car),
                subtitle: carSubtitle(car, group, params.languageCode),
                image: carImage(car, group),
                ...(currency ? {price: {amount: dailyRate, currency, per: "day" as const}} : {}),
                section: "carRental",
                path: `/cars/${car._id.toString()}`,
            },
        };
    });
}

/** The merged rows sorted (price or newest) and paged, as catalog items. */
async function pageOf(rows: CarRow[], params: PortalBrowseParams) {
    if (params.sort === "priceAsc") rows.sort((a, b) => a.price - b.price);
    else if (params.sort === "priceDesc") rows.sort((a, b) => b.price - a.price);
    else rows.sort((a, b) => b.created - a.created);
    const items = await catalogItems(rows.slice(params.skip, params.skip + params.limit), (row) => row.item);
    return {items, total: rows.length};
}

/** What a "new since" ask keeps: the cars and the classes it is about, and the models when it names some. */
type CarNarrowing = {cars?: Record<string, unknown>; classes?: Record<string, unknown>; models?: Set<string>};

/**
 * Without dates, one list of cars (D214): each car rented on its own, and each model a class is booked with ("Fiat
 * Panda", at the class's price, marked as possibly a similar car).
 */
async function browseAllCars(params: PortalBrowseParams, narrowing: CarNarrowing = {}) {
    const currencies = await configCurrencies(CarRentalConfig, params.companyIds);
    const companyIds = samePriceCurrencyCompanies(params.companyIds, currencies, params);
    const [exact, models] = await Promise.all([
        exactRows(params, companyIds, currencies, narrowing.cars ?? {}),
        modelRows(params, companyIds, currencies, narrowing.classes ?? {}),
    ]);
    return pageOf([...exact, ...models.filter((row) => !narrowing.models || narrowing.models.has(row.item.id))], params);
}

/**
 * A "new since" ask in car terms: a model's id is `{class id}~{make}~{model}` (D214), so the models a person keeps are
 * found through their class, and only those models come back.
 */
function carNarrowing(context: PortalNewSinceContext): CarNarrowing {
    const models = context.ids?.filter((id) => id.includes("~"));
    return {
        cars: newSinceClause(context),
        classes: newSinceClause({since: context.since, ids: models?.map((id) => id.split("~")[0])}),
        ...(models ? {models: new Set(models)} : {}),
    };
}

/** With dates: the models of the classes free for the trip (the free cars' models), each at the class's trip price. */
async function modelTripRows(classes: AvailableCar[], params: PortalBrowseParams): Promise<CarRow[]> {
    const companies = [...new Map(classes.map((row) => [row.company.toString(), row.company])).values()];
    const [cars, ratings] = await Promise.all([
        classCars(companies, classes.map((row) => row.category)),
        rentalReviewService.publishedRatingsByCategory(params.companyIds),
    ]);
    const query = params.query?.toLowerCase();
    return classes.flatMap((row) => {
        const free = cars.filter((car) => row.freeIds.has(String(car._id)));
        const rating = ratings.get(row.category._id.toString());
        return classModels(row.category, free)
            .filter((model) => !query || model.title.toLowerCase().includes(query) || row.category.name.toLowerCase().includes(query))
            .map((model) => ({
                company: row.company,
                currency: row.currency,
                price: row.total,
                created: row.category.createdAt?.getTime() ?? 0,
                item: modelItem(model, row.category, params.languageCode, {amount: row.total, currency: row.currency}, {city: row.city, tripQuery: row.tripQuery, rating: catalogRating(rating?.average, rating?.count)}),
            }));
    });
}

/** With dates, one list of the cars free for the trip (D214): the exact cars and the free models of each class, priced for it. */
async function browseAllAvailable(params: PortalBrowseParams, trip: RentalPortalTripType) {
    const companyIds = params.companyIds.slice(0, TRIP_COMPANIES_MAX);
    const [exact, classes] = await Promise.all([
        Promise.all(companyIds.map((companyId) => exactTripRows(companyId, trip, params))).then((found) => found.flat()),
        Promise.all(companyIds.map((companyId) => availableInCompany(companyId, trip, params))).then((found) => found.flat()),
    ]);
    const rows = [...exact, ...await modelTripRows(classes, params)];
    // Trip prices are compared only between companies charging in one currency.
    const currencies = new Map(rows.flatMap((row) => (row.currency ? [[row.company.toString(), row.currency] as const] : [])));
    const unique = [...new Map(rows.map((row) => [row.company.toString(), row.company])).values()];
    const comparable = new Set(samePriceCurrencyCompanies(unique, currencies, params).map(String));
    return pageOf(rows
        .filter((row) => comparable.has(row.company.toString()))
        .filter((row) => (params.priceMin == null || row.price >= params.priceMin) && (params.priceMax == null || row.price <= params.priceMax)), params);
}

/** The trip of the car filters (`f.pickupDate` …), when all of it is there and valid. */
function tripOf(params: PortalBrowseParams): RentalPortalTripType | null {
    const parsed = rentalPortalTripSchema(params.languageCode).safeParse({
        pickupDate: filterValue(params.filters, "pickupDate"),
        pickupTime: filterValue(params.filters, "pickupTime"),
        returnDate: filterValue(params.filters, "returnDate"),
        returnTime: filterValue(params.filters, "returnTime"),
    });
    // The schema is built from RentalPortalTripDef, the same def RentalPortalTripType is inferred from;
    // buildCreateZodSchema only types its result as ZodObject<any>.
    return parsed.success ? (parsed.data as RentalPortalTripType) : null;
}

/** The car rental section of the portal: companies by their locations' cities, their car classes, free cars for a trip. */
export function registerRentalPortalProvider(): void {
    registerPortalProvider({
        key: "carRental",
        order: 20,
        sitePath: "car-rental",
        // As the portal names it: the section (sinfonia `portalSectionName`) and its kinds' tabs (`portalKindName`).
        names: {
            "en-US": {title: "Car rental", description: "Compare rental companies and book a car for your dates.", kinds: {vehicle: "Cars"}},
            "sq-AL": {title: "Qiraja e makinave", description: "Krahasoni kompanitë e qirasë dhe rezervoni një makinë për datat tuaja.", kinds: {vehicle: "Makina"}},
            "it-IT": {title: "Noleggio auto", description: "Confronta i noleggiatori e prenota un'auto per le tue date.", kinds: {vehicle: "Auto"}},
            "fr-FR": {title: "Location de voitures", description: "Comparez les loueurs et réservez une voiture pour vos dates.", kinds: {vehicle: "Voitures"}},
            "de-CH": {title: "Autovermietung", description: "Vergleichen Sie Vermieter und buchen Sie ein Auto für Ihre Daten.", kinds: {vehicle: "Autos"}},
        },
        // One list of cars (D214): the cars rented on their own and the models the classes are booked with.
        kinds: ["vehicle"],
        companyIds: rentalPortalCompanyIds,
        citiesByCompany: (companyIds) => addressCitiesByCompany(RentalLocation, companyIds, {isActive: true}),
        browse(params) {
            const trip = tripOf(params);
            return trip ? browseAllAvailable(params, trip) : browseAllCars(params);
        },
        // Cars or classes added after the date (D178), whatever the trip: a saved trip's dates pass, its car filters stay.
        newSince: (context: PortalNewSinceContext) => browseAllCars({...context, sort: "newest", skip: 0}, carNarrowing(context)),
        // A car class's page (D181): `/categories/{slug or id}`, with or without a trip's dates.
        itemAt: async ({scope, companyId, path, languageCode}) => {
            const [page, ref] = itemPagePath(path).segments;
            // A car rented on its own (D198): `/cars/{id}`.
            if (page === "cars") {
                const clause = idClause(ref);
                if (!clause) return undefined;
                const {items} = await browseCars({kind: "vehicle", scope, companyIds: [companyId], filters: {}, skip: 0, limit: 1, languageCode}, clause);
                return items[0] ? {item: items[0], schemaType: "Product"} : undefined;
            }
            if (page !== "categories" || !ref) return undefined;
            // A model of the class (D214): `/categories/{slug or id}?model=Fiat Panda`.
            const model = itemPagePath(path).query.get("model");
            if (model) {
                const params = {kind: "vehicle", scope, companyIds: [companyId], filters: {}, skip: 0, limit: 1, languageCode};
                const rows = await modelRows(params, [companyId], await configCurrencies(CarRentalConfig, [companyId]), slugOrIdClause(ref));
                const [item] = await catalogItems(rows.filter((row) => row.item.title.toLowerCase() === model.toLowerCase()).slice(0, 1), (row) => row.item);
                if (item) return {item, schemaType: "Product"};
            }
            const {items} = await browseCategories({kind: "vehicleCategory", scope, companyIds: [companyId], filters: {}, skip: 0, limit: 1, languageCode}, slugOrIdClause(ref));
            return items[0] ? {item: items[0], schemaType: "Product"} : undefined;
        },
    });
}
