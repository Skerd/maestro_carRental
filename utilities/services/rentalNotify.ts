import type {ObjectId} from "mongodb";
import type {ClientSession} from "mongoose";
import {emitNotificationEvent} from "@coreModule/domain/notifications/notificationEventBus";
import {decimalToNumber, nestedEntityToRef} from "@coreModule/utilities/mappers/common.mapper";
import {runAfterCommit} from "@coreModule/utilities/middlewares/transactionUtils";
import {generateRecordAccessToken} from "@coreModule/utilities/security/recordAccessToken";
import {RENTAL_RESERVATION_LINK_PURPOSE} from "armonia/src/modules/carRental/api/carRental/private/rentalReservation/rentalReservation.constants";
import type {IRentalReservation} from "@carRentalModule/database/schemas/rentalReservation/rentalReservation";
import {carRentalConfigService} from "@carRentalModule/database/schemas/carRentalConfig/carRentalConfig.service";
import {NotificationEventCodes} from "@carRentalModule/domain/notifications/notificationEventCodes";
import type {RentalCustomerEmailKind} from "@carRentalModule/utilities/emails/sendRentalCustomerMail";
import {dispatchRentalCustomerEmail} from "@carRentalModule/utilities/emails/rentalCustomerEmailDispatch";
import {rentalEmailEventType} from "@carRentalModule/kafka/kafkaProducer";
import {companySiteUrl, portalAccountUrl} from "@coreModule/utilities/marketing/portalCompanies";

import {currencyService} from "@coreModule/database/schemas/currency/currency.service";
import {companyService} from "@coreModule/database/schemas/company/company.service";
import {defaultRoleSuffix} from "@coreModule/database/schemas/role/role.defaults";
import {roleService} from "@coreModule/database/schemas/role/role.service";
import {userService} from "@coreModule/database/schemas/user/user.service";
import {escapeRegex} from "@coreModule/utilities/helpers";
import {carRentalDefaultRoles} from "@carRentalModule/database/schemas/role/carRental.role.defaults";

const RENTAL_MANAGER = carRentalDefaultRoles.find((role) => role.slug === "rental_manager");
const RENTAL_MANAGER_SUFFIX = RENTAL_MANAGER ? defaultRoleSuffix(RENTAL_MANAGER) : undefined;
function formatLocal(date: Date, timeZone: string, languageCode: string): string {
    return new Intl.DateTimeFormat(languageCode, {timeZone, dateStyle: "medium", timeStyle: "short"}).format(date);
}

/** An amount in the booking's currency, for the customer's emails. */
export async function formatAmount(reservation: IRentalReservation, amount: number, languageCode: string): Promise<string> {
    const currency = await currencyService.findById(nestedEntityToRef(reservation.pricing.currency), {}, undefined, "abbreviation");
    try {
        return new Intl.NumberFormat(languageCode, {style: "currency", currency: currency?.abbreviation ?? "EUR"}).format(amount);
    } catch {
        return `${amount} ${currency?.abbreviation ?? ""}`.trim();
    }
}

/**
 * Emails the customer about their booking once the caller's transaction has
 * committed (right away without one), through the kind's Kafka topic (D188).
 * The agreement or invoice PDF is built only when the email is really sent.
 * Uses the booking's contact email, which a guest gave and a signed-in
 * customer confirmed, with a fresh manage link.
 */
export async function notifyRentalCustomer(
    kind: RentalCustomerEmailKind,
    reservation: IRentalReservation,
    ctx: {session?: ClientSession | null; languageCode: string},
    options: {note?: string; withAgreement?: boolean; invoiceId?: ObjectId} = {},
): Promise<void> {
    await runAfterCommit(ctx.session, async () => {
        const companyId = nestedEntityToRef(reservation.company);
        const company = await companyService.findById(companyId, {}, undefined, "name siteSlug");
        if (!company) return;
        const {snapshot, contact} = reservation;
        await dispatchRentalCustomerEmail({
            eventType: rentalEmailEventType(kind),
            timestamp: Date.now(),
            rentalReservationId: reservation._id.toString(),
            kind,
            companyId: String(companyId),
            companyName: company.name,
            languageCode: ctx.languageCode,
            email: contact.email,
            fullName: `${contact.firstName} ${contact.lastName}`.trim(),
            number: reservation.number,
            // An exact booking names its car (D198); a class booking its class.
            categoryName: snapshot.vehicleTitle ?? snapshot.categoryName,
            pickupAt: formatLocal(reservation.pickupAt, snapshot.timezone, ctx.languageCode),
            pickupLocation: [snapshot.pickupLocationName, snapshot.pickupAddress].filter(Boolean).join(", "),
            returnAt: formatLocal(reservation.returnAt, snapshot.timezone, ctx.languageCode),
            returnLocation: [snapshot.returnLocationName, snapshot.returnAddress].filter(Boolean).join(", "),
            total: await formatAmount(reservation, decimalToNumber(reservation.pricing.grandTotal) ?? 0, ctx.languageCode),
            manageToken: generateRecordAccessToken({
                purpose: RENTAL_RESERVATION_LINK_PURPOSE,
                companyId: companyId,
                recordId: reservation._id,
                version: reservation.manageTokenVersion,
            }),
            manageUrl: companySiteUrl({_id: company._id, siteSlug: company.siteSlug}, "/car-rental/manage"),
            // A guest booking is in no account (yet): the link would open an account without it.
            accountUrl: reservation.customer ? portalAccountUrl() : undefined,
            note: options.note,
            withAgreement: options.withAgreement,
            invoiceId: options.invoiceId?.toString(),
        });
    });
}

type RentalNotificationCode = (typeof NotificationEventCodes)[keyof typeof NotificationEventCodes];

/**
 * Who hears about bookings and the fleet: the staff listed in the rental settings, else the company's admins and Rental
 * Managers, so a company that never set the list still learns about new bookings and expiring papers (TD-B303), as the
 * dental clinic does.
 */
async function staffReceiverIds(companyId: ObjectId, languageCode: string): Promise<string[]> {
    const config = await carRentalConfigService.findForCompany(companyId, {languageCode});
    const listed = (config?.notifyUsers ?? []).map((user) => String(nestedEntityToRef(user)));
    if (listed.length) return listed;
    const roles = await roleService.find(
        {company: companyId, $or: [{isAdmin: true}, ...(RENTAL_MANAGER_SUFFIX ? [{slug: {$regex: `${escapeRegex(RENTAL_MANAGER_SUFFIX)}$`}}] : [])]},
        {}, undefined, "_id",
    );
    if (!roles.length) return [];
    const staff = await userService.find(
        {roles: {$elemMatch: {company: companyId, active: "active", roles: {$in: roles.map((role) => role._id)}}}},
        {}, undefined, "_id",
    );
    return staff.map((user) => user._id.toString());
}

/** In-app alert to the staff listed in the rental settings. */
export async function notifyRentalStaff(
    code: RentalNotificationCode,
    reservation: IRentalReservation,
    ctx: {session?: ClientSession | null; languageCode: string},
): Promise<void> {
    const companyId = nestedEntityToRef(reservation.company);
    const receiverIds = await staffReceiverIds(companyId, ctx.languageCode);
    if (!receiverIds.length) return;
    await runAfterCommit(ctx.session, async () => {
        emitNotificationEvent(code, {
            receiverIds,
            payload: {
                companyId: String(companyId),
                languageCode: ctx.languageCode,
                reservationId: reservation._id.toString(),
                number: reservation.number,
                categoryName: reservation.snapshot.categoryName,
            },
        });
    });
}

/** In-app alert about a vehicle (expiring paperwork, service due) to the rental staff. Emits right away. */
export async function notifyFleetStaff(
    code: RentalNotificationCode,
    companyId: ObjectId,
    payload: Record<string, unknown>,
    languageCode: string,
): Promise<void> {
    const receiverIds = await staffReceiverIds(companyId, languageCode);
    if (!receiverIds.length) return;
    emitNotificationEvent(code, {receiverIds, payload: {companyId: String(companyId), languageCode, ...payload}});
}
