import {beforeEach, describe, expect, it, vi} from "vitest";
import {ObjectId} from "mongodb";
import {Types} from "mongoose";

// D178: a booking made signed in links to the customer's account on the portal; a guest's booking is in no account.
const {sent, companyId} = vi.hoisted(() => {
    process.env.SINFONIA_CLIENT_URLS = "core=http://panel.example.test:5211,portal=http://portal.example.test:5212";
    return {sent: [] as {accountUrl?: string; manageUrl: string}[], companyId: {value: ""}};
});
vi.mock("@carRentalModule/utilities/emails/sendRentalCustomerMail", () => ({
    sendRentalCustomerMail: vi.fn(async (mail: {accountUrl?: string; manageUrl: string}) => {
        sent.push(mail);
    }),
}));
vi.mock("@coreModule/database/schemas/company/company.service", async () => {
    const {ObjectId: Id} = await import("mongodb");
    return {companyService: {findById: vi.fn(async () => ({_id: new Id(companyId.value), name: "Rent & Go", siteSlug: "rent-go"}))}};
});
vi.mock("@coreModule/database/schemas/currency/currency.service", () => ({
    currencyService: {findById: vi.fn(async () => ({abbreviation: "EUR"}))},
}));
vi.mock("@coreModule/utilities/security/recordAccessToken", () => ({generateRecordAccessToken: () => "token"}));
const alerts = vi.hoisted(() => ({
    listed: [] as string[],
    roleFilters: [] as unknown[],
    staff: [] as string[],
    emit: vi.fn(),
}));
vi.mock("@carRentalModule/database/schemas/carRentalConfig/carRentalConfig.service", () => ({
    carRentalConfigService: {findForCompany: vi.fn(async () => ({notifyUsers: alerts.listed}))},
}));
vi.mock("@coreModule/database/schemas/role/role.service", async () => {
    const {ObjectId: Id} = await import("mongodb");
    return {roleService: {find: vi.fn(async (filter: unknown) => {
        alerts.roleFilters.push(filter);
        return [{_id: new Id()}];
    })}};
});
vi.mock("@coreModule/database/schemas/user/user.service", () => ({
    userService: {find: vi.fn(async () => alerts.staff.map((id) => ({_id: {toString: () => id}})))},
}));
vi.mock("@coreModule/domain/notifications/notificationEventBus", () => ({emitNotificationEvent: alerts.emit}));

import RentalReservation from "@carRentalModule/database/schemas/rentalReservation/rentalReservation";
import {notifyFleetStaff, notifyRentalCustomer} from "@carRentalModule/utilities/services/rentalNotify";
import {NotificationEventCodes} from "@carRentalModule/domain/notifications/notificationEventCodes";

const company = new ObjectId();
companyId.value = company.toString();

function reservation(customer?: ObjectId) {
    return new RentalReservation({
        company,
        number: "RR-20261201-ABCD1234",
        pickupAt: new Date("2026-12-01T09:00:00Z"),
        returnAt: new Date("2026-12-03T09:00:00Z"),
        snapshot: {categoryName: "Compact", pickupLocationName: "Airport", returnLocationName: "Airport", timezone: "Europe/Tirane"},
        contact: {firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "+355690000000"},
        pricing: {currency: new ObjectId(), grandTotal: Types.Decimal128.fromString("120.00")},
        ...(customer ? {customer} : {}),
    });
}

beforeEach(() => {
    sent.length = 0;
});

describe("notifyRentalCustomer", () => {
    it("links a signed-in customer's booking to their account on the portal apex", async () => {
        await notifyRentalCustomer("confirmed", reservation(new ObjectId()), {languageCode: "en-US"});
        expect(sent).toHaveLength(1);
        expect(sent[0].accountUrl).toBe("http://portal.example.test:5212/account");
        expect(sent[0].manageUrl).toBe("http://rent-go.portal.example.test:5212/car-rental/manage");
    });

    it("leaves the account link out of a guest's booking", async () => {
        await notifyRentalCustomer("confirmed", reservation(), {languageCode: "en-US"});
        expect(sent).toHaveLength(1);
        expect(sent[0].accountUrl).toBeUndefined();
    });
});

// TD-B303: with nobody listed in the rental settings, bookings and fleet alerts reached no one.
describe("rental staff alerts", () => {
    beforeEach(() => {
        alerts.roleFilters.length = 0;
        alerts.emit.mockClear();
    });

    it("go to the staff listed in the rental settings", async () => {
        const listed = new ObjectId().toString();
        alerts.listed = [listed];
        await notifyFleetStaff(NotificationEventCodes.VEHICLE_INSURANCE_EXPIRED, company, {plate: "AA 123 BB"}, "en-US");
        expect(alerts.emit.mock.calls[0][1].receiverIds).toEqual([listed]);
        expect(alerts.roleFilters).toHaveLength(0);
    });

    it("go to the admins and Rental Managers when nobody is listed", async () => {
        const manager = new ObjectId().toString();
        alerts.listed = [];
        alerts.staff = [manager];
        await notifyFleetStaff(NotificationEventCodes.VEHICLE_INSURANCE_EXPIRED, company, {plate: "AA 123 BB"}, "en-US");
        expect(alerts.emit.mock.calls[0][1].receiverIds).toEqual([manager]);
        expect(JSON.stringify(alerts.roleFilters[0])).toContain("isAdmin");
        expect(JSON.stringify(alerts.roleFilters[0])).toContain("rental_manager");
    });
});
