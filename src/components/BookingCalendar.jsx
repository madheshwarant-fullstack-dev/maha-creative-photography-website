import React, { useMemo } from "react";
import "../assets/css/BookingCalendar.css";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

/**
 * Interactive monthly booking calendar displaying real-time date availability.
 *
 * Modes:
 * - "client": Disables Past, Blocked, and Fully Booked dates from selection.
 * - "admin": Allows clicking any date to view bookings or block/unblock dates.
 */
function BookingCalendar({
    monthKey,
    daysMap = {},
    conflictsByDate = {},
    todayKey = "",
    selectedDate = "",
    maxBookingsPerDay = 2,
    loading = false,
    error = "",
    mode = "client",
    onPrevMonth,
    onNextMonth,
    onJumpToday,
    onSelectDate,
    onRetry,
}) {
    const { year, monthIndex, leadingEmptyCells, monthDays } = useMemo(() => {
        const match = /^(\d{4})-(\d{2})$/.exec(monthKey || "");
        const now = new Date();
        const y = match ? Number(match[1]) : now.getFullYear();
        const mIdx = match ? Number(match[2]) - 1 : now.getMonth();

        const firstWeekday = new Date(Date.UTC(y, mIdx, 1)).getUTCDay();
        const daysInMonth = new Date(Date.UTC(y, mIdx + 1, 0)).getUTCDate();
        const list = [];

        for (let d = 1; d <= daysInMonth; d++) {
            const key = `${y}-${String(mIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            list.push({ dayNum: d, dateKey: key });
        }

        return {
            year: y,
            monthIndex: mIdx,
            leadingEmptyCells: firstWeekday,
            monthDays: list,
        };
    }, [monthKey]);

    const monthTitle = `${MONTH_NAMES[monthIndex] || ""} ${year}`;

    const resolveCellInfo = (dateKey) => {
        const info = daysMap?.[dateKey];
        if (info) return info;

        const isPast = todayKey ? dateKey < todayKey : false;
        return {
            dateKey,
            activeBookings: 0,
            maxBookingsPerDay,
            remaining: isPast ? 0 : maxBookingsPerDay,
            isBlocked: false,
            blockedNote: "",
            isPast,
            status: isPast ? "past" : "available",
        };
    };

    const getCellBadgeText = (info) => {
        if (info.status === "past") return "Past";
        if (info.status === "blocked") return "Blocked";
        if (info.status === "full") {
            return mode === "admin"
                ? `${info.activeBookings}/${info.maxBookingsPerDay}`
                : "Full";
        }
        if (info.status === "limited") {
            return mode === "admin"
                ? `${info.activeBookings}/${info.maxBookingsPerDay}`
                : `${info.remaining} left`;
        }
        return mode === "admin" ? "0" : "Open";
    };

    const getCellAriaLabel = (dayNum, info) => {
        const base = `${dayNum} ${monthTitle}`;
        if (info.status === "past") return `${base}, Past date`;
        if (info.status === "blocked") {
            return `${base}, Manually blocked${info.blockedNote ? `: ${info.blockedNote}` : ""}`;
        }
        if (info.status === "full") {
            return `${base}, Fully booked (${info.activeBookings} of ${info.maxBookingsPerDay})`;
        }
        if (info.status === "limited") {
            return `${base}, Limited availability (${info.remaining} of ${info.maxBookingsPerDay} remaining)`;
        }
        return `${base}, Available`;
    };

    return (
        <div className="booking-calendar-card" role="region" aria-label="Booking Availability Calendar">
            {/* Header & Navigation */}
            <div className="booking-cal-header">
                <h5 className="booking-cal-month-title">{monthTitle}</h5>

                <div className="booking-cal-nav">
                    {onJumpToday && (
                        <button
                            type="button"
                            className="booking-cal-nav-btn"
                            onClick={onJumpToday}
                            disabled={loading}
                        >
                            Today
                        </button>
                    )}
                    <button
                        type="button"
                        className="booking-cal-nav-btn"
                        aria-label="Previous month"
                        onClick={onPrevMonth}
                        disabled={loading}
                    >
                        <i className="bi bi-chevron-left" aria-hidden="true"></i>
                    </button>
                    <button
                        type="button"
                        className="booking-cal-nav-btn"
                        aria-label="Next month"
                        onClick={onNextMonth}
                        disabled={loading}
                    >
                        <i className="bi bi-chevron-right" aria-hidden="true"></i>
                    </button>
                </div>
            </div>

            {error && (
                <div className="alert alert-danger py-2 px-3 small d-flex align-items-center justify-content-between gap-2 mb-3">
                    <span>{error}</span>
                    {onRetry && (
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-danger rounded-pill px-3"
                            onClick={onRetry}
                        >
                            Retry
                        </button>
                    )}
                </div>
            )}

            {/* Weekday Column Headings */}
            <div className="booking-cal-weekdays" aria-hidden="true">
                {WEEKDAYS.map((wd) => (
                    <div className="booking-cal-weekday" key={wd}>
                        {wd}
                    </div>
                ))}
            </div>

            {/* Loading Skeleton or Interactive Grid */}
            {loading ? (
                <div className="booking-cal-grid" aria-busy="true" aria-label="Loading calendar dates">
                    {Array.from({ length: 35 }).map((_, idx) => (
                        <div className="booking-cal-skeleton" key={`cal-skel-${idx}`}></div>
                    ))}
                </div>
            ) : (
                <div className="booking-cal-grid" role="grid" aria-label={monthTitle}>
                    {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
                        <div className="booking-cal-empty" key={`empty-${idx}`} aria-hidden="true"></div>
                    ))}

                    {monthDays.map(({ dayNum, dateKey }) => {
                        const info = resolveCellInfo(dateKey);
                        const dayConflict = conflictsByDate?.[dateKey];
                        const hasAdminAlert =
                            mode === "admin" &&
                            dayConflict &&
                            (dayConflict.hasLegacyMissingTimes || dayConflict.hasOverlaps);
                        const isSelected = selectedDate === dateKey;
                        const isToday = todayKey === dateKey;
                        const isDisabled =
                            mode === "client" &&
                            (info.status === "past" ||
                                info.status === "blocked" ||
                                info.status === "full");

                        return (
                            <button
                                key={dateKey}
                                type="button"
                                className={`booking-cal-cell status-${info.status} ${
                                    isSelected ? "is-selected" : ""
                                } ${isToday ? "is-today" : ""}`}
                                disabled={isDisabled}
                                aria-label={getCellAriaLabel(dayNum, info)}
                                aria-pressed={isSelected}
                                title={
                                    info.status === "blocked" && info.blockedNote
                                        ? `Blocked: ${info.blockedNote}`
                                        : getCellAriaLabel(dayNum, info)
                                }
                                onClick={() => onSelectDate && onSelectDate(dateKey, info)}
                            >
                                <span className="booking-cal-day-num">{dayNum}</span>
                                <span className="booking-cal-badge">
                                    {info.status === "blocked" && (
                                        <i className="bi bi-lock-fill me-1" aria-hidden="true"></i>
                                    )}
                                    {hasAdminAlert && (
                                        <i
                                            className="bi bi-exclamation-triangle-fill text-danger me-1"
                                            aria-label="Scheduling warning"
                                        ></i>
                                    )}
                                    {getCellBadgeText(info)}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Status Legend */}
            <div className="booking-cal-legend" aria-label="Calendar status legend">
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot available" aria-hidden="true"></span>
                    Available
                </span>
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot limited" aria-hidden="true"></span>
                    Limited Availability
                </span>
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot full" aria-hidden="true"></span>
                    Fully Booked
                </span>
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot past" aria-hidden="true"></span>
                    Past Date
                </span>
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot blocked" aria-hidden="true"></span>
                    Manually Blocked
                </span>
                <span className="booking-cal-legend-item">
                    <span className="booking-cal-dot selected" aria-hidden="true"></span>
                    Selected Date
                </span>
            </div>
        </div>
    );
}

export default BookingCalendar;
