import type {ViewConfig} from "armonia/src/modules/core/api/auxiliary/private/viewConfig";
import {
    RENTAL_TERMS_TEXT_MAX,
    RENTAL_TERMS_VERSION_MAX,
} from "armonia/src/modules/carRental/api/carRental/private/carRentalConfig/carRentalConfig.schema-def";
import {CARD_PAYMENTS_AVAILABLE} from "armonia/src/modules/finance/helpers/cardPaymentAvailability";

const API_URL = "/api/carRental/carRentalConfig";

// Card payments are "Coming soon" (D190): the two online policies show it and cannot be picked; every booking is paid at the desk.
const onlineSoon = !CARD_PAYMENTS_AVAILABLE;
const paymentPolicyOptions = [
    {value: "pay_at_pickup", label: "form.paymentPolicy.pay_at_pickup"},
    {value: "prepay_online", label: onlineSoon ? "form.paymentPolicy.prepay_online_soon" : "form.paymentPolicy.prepay_online", disabled: onlineSoon},
    {value: "customer_choice", label: onlineSoon ? "form.paymentPolicy.customer_choice_soon" : "form.paymentPolicy.customer_choice", disabled: onlineSoon},
];

/**
 * One settings record, edited in place. Each collapse is its own page under
 * Configurations → Car rental (`skipRenderWhenFormExtraNotTruthy`).
 */
export const carRentalConfigEditFormView: ViewConfig = {
    model: "carrentalconfigs",
    viewType: "form",
    viewMode: "edit",
    accessModel: "carrentalconfigs",
    apiUrl: API_URL,
    method: "PATCH",
    nodes: [
        {
            render: "#TitleWithCollapse",
            props: {
                title: "form.bookingSectionTitle",
                skipRenderWhenFormExtraNotTruthy: "sectionBooking",
            },
            permissions: {
                readAny: [
                    "publicBookingEnabled",
                    "listedOnPortal",
                    "guestBookingAllowed",
                    "currency",
                    "minRentalHours",
                    "maxRentalDays",
                    "minLeadTimeHours",
                    "maxAdvanceDays",
                    "turnaroundBufferMinutes",
                    "lateGraceMinutes",
                ],
                writeAny: [
                    "publicBookingEnabled",
                    "listedOnPortal",
                    "guestBookingAllowed",
                    "currency",
                    "minRentalHours",
                    "maxRentalDays",
                    "minLeadTimeHours",
                    "maxAdvanceDays",
                    "turnaroundBufferMinutes",
                    "lateGraceMinutes",
                ],
            },
            children: [
                {
                    render: "#FormGrid",
                    props: {columns: 3},
                    children: [
                        {
                            render: "#Field",
                            permissions: {
                                read: "publicBookingEnabled",
                                write: "publicBookingEnabled",
                            },
                            field: {
                                name: "publicBookingEnabled",
                                widget: "#Switch",
                                label: "form.publicBookingEnabledLabel",
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "guestBookingAllowed",
                                write: "guestBookingAllowed",
                            },
                            field: {
                                name: "guestBookingAllowed",
                                widget: "#Switch",
                                label: "form.guestBookingAllowedLabel",
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "listedOnPortal",
                                write: "listedOnPortal",
                            },
                            field: {
                                name: "listedOnPortal",
                                widget: "#Switch",
                                label: "form.listedOnPortalLabel",
                            },
                        },
                    ],
                },
                {
                    // The booking rules start their own grid, apart from the publishing switches above (UX-04).
                    render: "#FormGrid",
                    props: {columns: 3},
                    children: [
                        {
                            render: "#Field",
                            permissions: {read: "currency", write: "currency"},
                            field: {
                                name: "currency",
                                widget: "#ApiSelect",
                                label: "form.currencyLabel",
                                placeholder: "form.currencyPlaceholder",
                                required: true,
                                widgetProps: {
                                    apiUrl: "/api/finance/currency/select",
                                    pageSize: 50,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "minRentalHours",
                                write: "minRentalHours",
                            },
                            field: {
                                name: "minRentalHours",
                                widget: "#Input",
                                label: "form.minRentalHoursLabel",
                                placeholder: "form.minRentalHoursPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 1, max: 720},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "maxRentalDays",
                                write: "maxRentalDays",
                            },
                            field: {
                                name: "maxRentalDays",
                                widget: "#Input",
                                label: "form.maxRentalDaysLabel",
                                placeholder: "form.maxRentalDaysPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 1, max: 365},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "minLeadTimeHours",
                                write: "minLeadTimeHours",
                            },
                            field: {
                                name: "minLeadTimeHours",
                                widget: "#Input",
                                label: "form.minLeadTimeHoursLabel",
                                placeholder: "form.minLeadTimeHoursPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 0, max: 720},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "maxAdvanceDays",
                                write: "maxAdvanceDays",
                            },
                            field: {
                                name: "maxAdvanceDays",
                                widget: "#Input",
                                label: "form.maxAdvanceDaysLabel",
                                placeholder: "form.maxAdvanceDaysPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 1, max: 730},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "turnaroundBufferMinutes",
                                write: "turnaroundBufferMinutes",
                            },
                            field: {
                                name: "turnaroundBufferMinutes",
                                widget: "#Input",
                                label: "form.turnaroundBufferMinutesLabel",
                                placeholder:
                                    "form.turnaroundBufferMinutesPlaceholder",
                                required: true,
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 1440,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "lateGraceMinutes",
                                write: "lateGraceMinutes",
                            },
                            field: {
                                name: "lateGraceMinutes",
                                widget: "#Input",
                                label: "form.lateGraceMinutesLabel",
                                placeholder: "form.lateGraceMinutesPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 0, max: 720},
                            },
                        },
                    ],
                },
            ],
        },
        {
            render: "#TitleWithCollapse",
            props: {
                title: "form.paymentSectionTitle",
                skipRenderWhenFormExtraNotTruthy: "sectionPayment",
            },
            permissions: {
                readAny: [
                    "paymentPolicy",
                    "holdMinutes",
                    "vatRate",
                    "pricesIncludeVat",
                    "freeCancellationHours",
                    "cancellationFeePercent",
                ],
                writeAny: [
                    "paymentPolicy",
                    "holdMinutes",
                    "vatRate",
                    "pricesIncludeVat",
                    "freeCancellationHours",
                    "cancellationFeePercent",
                ],
            },
            children: [
                {
                    render: "#FormGrid",
                    props: {columns: 3},
                    children: [
                        {
                            render: "#Field",
                            permissions: {
                                read: "paymentPolicy",
                                write: "paymentPolicy",
                            },
                            field: {
                                name: "paymentPolicy",
                                widget: "#SimpleSelect",
                                label: "form.paymentPolicyLabel",
                                placeholder: "form.paymentPolicyPlaceholder",
                                required: true,
                                widgetProps: {
                                    options: paymentPolicyOptions,
                                    className: "grow w-full",
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "holdMinutes",
                                write: "holdMinutes",
                            },
                            field: {
                                name: "holdMinutes",
                                widget: "#Input",
                                label: "form.holdMinutesLabel",
                                placeholder: "form.holdMinutesPlaceholder",
                                required: true,
                                // How long a booking waits for its online payment: nothing waits while card payments are
                                // off (D190), so the stored value is shown but cannot be changed.
                                widgetProps: {type: "number", min: 5, max: 120, ...(onlineSoon ? {disabled: true} : {})},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {read: "vatRate", write: "vatRate"},
                            field: {
                                name: "vatRate",
                                widget: "#Input",
                                label: "form.vatRateLabel",
                                placeholder: "form.vatRatePlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 0, max: 100},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "pricesIncludeVat",
                                write: "pricesIncludeVat",
                            },
                            field: {
                                name: "pricesIncludeVat",
                                widget: "#Switch",
                                label: "form.pricesIncludeVatLabel",
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "freeCancellationHours",
                                write: "freeCancellationHours",
                            },
                            field: {
                                name: "freeCancellationHours",
                                widget: "#Input",
                                label: "form.freeCancellationHoursLabel",
                                placeholder:
                                    "form.freeCancellationHoursPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 0, max: 720},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "cancellationFeePercent",
                                write: "cancellationFeePercent",
                            },
                            field: {
                                name: "cancellationFeePercent",
                                widget: "#Input",
                                label: "form.cancellationFeePercentLabel",
                                placeholder:
                                    "form.cancellationFeePercentPlaceholder",
                                required: true,
                                widgetProps: {type: "number", min: 0, max: 100},
                            },
                        },
                    ],
                },
            ],
        },
        {
            render: "#TitleWithCollapse",
            props: {
                title: "form.termsSectionTitle",
                skipRenderWhenFormExtraNotTruthy: "sectionTerms",
            },
            permissions: {
                readAny: ["termsVersion", "termsText"],
                writeAny: ["termsVersion", "termsText"],
            },
            children: [
                {
                    render: "#FormGrid",
                    props: {columns: 1},
                    children: [
                        {
                            render: "#Field",
                            field: {
                                name: "termsVersion",
                                widget: "#Input",
                                label: "form.termsVersionLabel",
                                placeholder: "form.termsVersionPlaceholder",
                                widgetProps: {
                                    maxLength: RENTAL_TERMS_VERSION_MAX,
                                },
                            },
                            permissions: {
                                read: "termsVersion",
                                write: "termsVersion",
                            },
                        },
                        {
                            render: "#Field",
                            field: {
                                name: "termsText",
                                widget: "#Textarea",
                                label: "form.termsTextLabel",
                                placeholder: "form.termsTextPlaceholder",
                                widgetProps: {
                                    rows: 10,
                                    maxLength: RENTAL_TERMS_TEXT_MAX,
                                    className:
                                        "field-sizing-fixed max-h-96 min-h-40 overflow-y-auto",
                                },
                            },
                            permissions: {
                                read: "termsText",
                                write: "termsText",
                            },
                        },
                    ],
                },
            ],
        },
        {
            render: "#TitleWithCollapse",
            props: {
                title: "form.feesSectionTitle",
                skipRenderWhenFormExtraNotTruthy: "sectionFees",
            },
            permissions: {
                readAny: [
                    "youngDriverUnderAge",
                    "youngDriverDailyFee",
                    "additionalDriverDailyFee",
                    "oneWayFee",
                    "fuelPricePerQuarter",
                    "refuelServiceFee",
                    "lateFeePerHour",
                    "cleaningFee",
                    "smokingFee",
                    "fineAdminFee",
                    "exactCarTransfers",
                    "exactCarTransferFee",
                    "exactCarTransferNoticeHours",
                ],
                writeAny: [
                    "youngDriverUnderAge",
                    "youngDriverDailyFee",
                    "additionalDriverDailyFee",
                    "oneWayFee",
                    "fuelPricePerQuarter",
                    "refuelServiceFee",
                    "lateFeePerHour",
                    "cleaningFee",
                    "smokingFee",
                    "fineAdminFee",
                    "exactCarTransfers",
                    "exactCarTransferFee",
                    "exactCarTransferNoticeHours",
                ],
            },
            children: [
                {
                    render: "#FormGrid",
                    props: {columns: 3},
                    children: [
                        {
                            render: "#Field",
                            permissions: {
                                read: "youngDriverUnderAge",
                                write: "youngDriverUnderAge",
                            },
                            field: {
                                name: "youngDriverUnderAge",
                                widget: "#Input",
                                label: "form.youngDriverUnderAgeLabel",
                                placeholder:
                                    "form.youngDriverUnderAgePlaceholder",
                                widgetProps: {type: "number", min: 18, max: 30},
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "youngDriverDailyFee",
                                write: "youngDriverDailyFee",
                            },
                            field: {
                                name: "youngDriverDailyFee",
                                widget: "#Input",
                                label: "form.youngDriverDailyFeeLabel",
                                placeholder:
                                    "form.youngDriverDailyFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "additionalDriverDailyFee",
                                write: "additionalDriverDailyFee",
                            },
                            field: {
                                name: "additionalDriverDailyFee",
                                widget: "#Input",
                                label: "form.additionalDriverDailyFeeLabel",
                                placeholder:
                                    "form.additionalDriverDailyFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "oneWayFee",
                                write: "oneWayFee",
                            },
                            field: {
                                name: "oneWayFee",
                                widget: "#Input",
                                label: "form.oneWayFeeLabel",
                                placeholder: "form.oneWayFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "fuelPricePerQuarter",
                                write: "fuelPricePerQuarter",
                            },
                            field: {
                                name: "fuelPricePerQuarter",
                                widget: "#Input",
                                label: "form.fuelPricePerQuarterLabel",
                                placeholder:
                                    "form.fuelPricePerQuarterPlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "refuelServiceFee",
                                write: "refuelServiceFee",
                            },
                            field: {
                                name: "refuelServiceFee",
                                widget: "#Input",
                                label: "form.refuelServiceFeeLabel",
                                placeholder: "form.refuelServiceFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "lateFeePerHour",
                                write: "lateFeePerHour",
                            },
                            field: {
                                name: "lateFeePerHour",
                                widget: "#Input",
                                label: "form.lateFeePerHourLabel",
                                placeholder: "form.lateFeePerHourPlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "cleaningFee",
                                write: "cleaningFee",
                            },
                            field: {
                                name: "cleaningFee",
                                widget: "#Input",
                                label: "form.cleaningFeeLabel",
                                placeholder: "form.cleaningFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "smokingFee",
                                write: "smokingFee",
                            },
                            field: {
                                name: "smokingFee",
                                widget: "#Input",
                                label: "form.smokingFeeLabel",
                                placeholder: "form.smokingFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "fineAdminFee",
                                write: "fineAdminFee",
                            },
                            field: {
                                name: "fineAdminFee",
                                widget: "#Input",
                                label: "form.fineAdminFeeLabel",
                                placeholder: "form.fineAdminFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                    ],
                },
                {
                    // Cars rented on their own (D198): offered online only where they will be, unless brought over.
                    render: "#FormGrid",
                    props: {columns: 3},
                    children: [
                        {
                            render: "#Field",
                            permissions: {
                                read: "exactCarTransfers",
                                write: "exactCarTransfers",
                            },
                            field: {
                                name: "exactCarTransfers",
                                widget: "#Switch",
                                label: "form.exactCarTransfersLabel",
                                description: "form.exactCarTransfersDescription",
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "exactCarTransferFee",
                                write: "exactCarTransferFee",
                            },
                            field: {
                                name: "exactCarTransferFee",
                                widget: "#Input",
                                label: "form.exactCarTransferFeeLabel",
                                placeholder: "form.exactCarTransferFeePlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 100000,
                                },
                            },
                        },
                        {
                            render: "#Field",
                            permissions: {
                                read: "exactCarTransferNoticeHours",
                                write: "exactCarTransferNoticeHours",
                            },
                            field: {
                                name: "exactCarTransferNoticeHours",
                                widget: "#Input",
                                label: "form.exactCarTransferNoticeHoursLabel",
                                placeholder: "form.exactCarTransferNoticeHoursPlaceholder",
                                widgetProps: {
                                    type: "number",
                                    min: 0,
                                    max: 720,
                                    step: 1,
                                },
                            },
                        },
                    ],
                },
            ],
        },
        {
            render: "#TitleWithCollapse",
            props: {
                title: "form.notificationsSectionTitle",
                skipRenderWhenFormExtraNotTruthy: "sectionAlerts",
            },
            permissions: {readAny: ["notifyUsers"], writeAny: ["notifyUsers"]},
            children: [
                {
                    render: "#Field",
                    field: {
                        name: "notifyUsers",
                        widget: "#ObjectIdChipsInput",
                        label: "form.notifyUsersLabel",
                        description: "form.notifyUsersDescription",
                        widgetProps: {
                            apiUrl: "/api/company/users/select",
                            placeholderKey: "form.selectUser",
                            removeTooltipKey: "form.removeUser",
                            selectPageSizeCreate: 50,
                            selectPageSizeEdit: 200,
                            labelRefFormExtraKey: "notifyUsers",
                        },
                    },
                    permissions: {read: "notifyUsers", write: "notifyUsers"},
                },
            ],
        },
    ],
};

export const carRentalConfigViews: ViewConfig[] = [carRentalConfigEditFormView];
