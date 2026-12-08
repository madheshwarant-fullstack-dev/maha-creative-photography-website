import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import {
    fetchAdminBookingCalendar,
    blockCalendarDateApi,
    unblockCalendarDateApi,
    updateBookingSettingsApi,
    updateBookingStatusApi,
    updateBookingTimesApi,
} from "../services/api";
import BookingCalendar from "./BookingCalendar";

const getInitialMonthKey = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const getTodayFallbackKey = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
        now.getDate()
    ).padStart(2, "0")}`;
};

const shiftMonthKey = (monthKey, delta) => {
    const [y, m] = monthKey.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
};

const getWeekRangeKeys = (dateKey) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey || "");
    if (!match) return { startKey: dateKey, endKey: dateKey };
    const anchor = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const dayOfWeek = anchor.getUTCDay();
    const start = new Date(anchor.getTime() - dayOfWeek * 86400000);
    const end = new Date(start.getTime() + 6 * 86400000);
    const fmt = (d) =>
        `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
            d.getUTCDate()
        ).padStart(2, "0")}`;
    return { startKey: fmt(start), endKey: fmt(end) };
};

const BOOKING_STATUSES = ["Pending", "Confirmed", "Completed", "Cancelled"];

const normalizeBookingStatus = (rawStatus) => {
    const clean = String(rawStatus || "").trim().toLowerCase();
    return BOOKING_STATUSES.find((s) => s.toLowerCase() === clean) || "Pending";
};

const STATUS_BADGE_CLASS = {
    Pending: "bg-warning text-dark",
    Confirmed: "bg-primary",
    Completed: "bg-success",
    Cancelled: "bg-danger",
};

function AdminBookingCalendar({ onBookingUpdated }) {
    const [monthKey, setMonthKey] = useState(getInitialMonthKey);
    const [todayKey, setTodayKey] = useState(getTodayFallbackKey);
    const [selectedDate, setSelectedDate] = useState(getTodayFallbackKey);
    const [daysMap, setDaysMap] = useState({});
    const [bookings, setBookings] = useState([]);
    const [blockedDates, setBlockedDates] = useState([]);
    const [conflictsByDate, setConflictsByDate] = useState({});
    const [maxBookingsPerDay, setMaxBookingsPerDay] = useState(2);
    const [bufferMinutes, setBufferMinutes] = useState(0);
    const [capacityInput, setCapacityInput] = useState("2");
    const [bufferInput, setBufferInput] = useState("0");

    const [viewMode, setViewMode] = useState("day"); // "day" | "week"
    const [statusFilter, setStatusFilter] = useState("All");
    const [blockNote, setBlockNote] = useState("");

    // Inline admin time-editor state for updating starting/ending times (including legacy bookings)
    const [editingTimeId, setEditingTimeId] = useState(null);
    const [editTimeForm, setEditTimeForm] = useState({
        eventDate: "",
        eventTime: "",
        eventEndTime: "",
    });

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [reloadTick, setReloadTick] = useState(0);
    const [toast, setToast] = useState({ show: false, type: "success", text: "" });
    const toastTimerRef = useRef(null);

    const showToast = useCallback((type, text) => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ show: true, type, text });
        toastTimerRef.current = setTimeout(() => {
            setToast((prev) => ({ ...prev, show: false }));
        }, 4500);
    }, []);

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;

            setLoading(true);
            setError("");

            try {
                const data = await fetchAdminBookingCalendar(monthKey, controller.signal);
                if (!active) return;

                if (data?.success) {
                    const normalizedList = (Array.isArray(data.bookings) ? data.bookings : []).map(
                        (b) => ({ ...b, status: normalizeBookingStatus(b.status) })
                    );
                    setDaysMap(data.days || {});
                    setBookings(normalizedList);
                    setBlockedDates(Array.isArray(data.blockedDates) ? data.blockedDates : []);
                    setConflictsByDate(data.conflictsByDate || {});
                    if (data.today) setTodayKey(data.today);
                    if (typeof data.maxBookingsPerDay === "number") {
                        setMaxBookingsPerDay(data.maxBookingsPerDay);
                        setCapacityInput(String(data.maxBookingsPerDay));
                    }
                    if (typeof data.bufferMinutes === "number") {
                        setBufferMinutes(data.bufferMinutes);
                        setBufferInput(String(data.bufferMinutes));
                    }
                } else {
                    setError(data?.message || "Unable to fetch booking calendar.");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") return;
                console.error("Admin calendar fetch error:", err);
                setError(
                    err.response?.data?.message || "Unable to load admin booking calendar."
                );
            } finally {
                if (active) setLoading(false);
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [monthKey, reloadTick]);

    const selectedDayInfo = daysMap?.[selectedDate] || {
        dateKey: selectedDate,
        activeBookings: 0,
        maxBookingsPerDay,
        remaining: maxBookingsPerDay,
        isBlocked: false,
        blockedNote: "",
        status: selectedDate < todayKey ? "past" : "available",
    };

    const weekRange = useMemo(() => getWeekRangeKeys(selectedDate), [selectedDate]);

    const visibleBookings = useMemo(() => {
        return bookings.filter((b) => {
            const bKey = b.eventDateKey;
            if (!bKey) return false;
            if (viewMode === "day") {
                if (bKey !== selectedDate) return false;
            } else {
                if (bKey < weekRange.startKey || bKey > weekRange.endKey) return false;
            }
            if (statusFilter !== "All" && b.status !== statusFilter) {
                return false;
            }
            return true;
        });
    }, [bookings, viewMode, selectedDate, weekRange, statusFilter]);

    const selectedDayConflicts = conflictsByDate?.[selectedDate] || null;
    const totalConflictDates = Object.keys(conflictsByDate || {}).length;

    const handleSelectDate = (dateKey, info) => {
        setSelectedDate(dateKey);
        setBlockNote(info?.blockedNote || "");
    };

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        const parsedMax = Number(capacityInput);
        const parsedBuffer = Number(bufferInput);
        if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 50) {
            showToast("warning", "Max bookings per day must be a whole number (1–50).");
            return;
        }
        if (!Number.isInteger(parsedBuffer) || parsedBuffer < 0 || parsedBuffer > 360) {
            showToast("warning", "Buffer time must be a whole number (0–360 minutes).");
            return;
        }

        try {
            setBusy(true);
            const res = await updateBookingSettingsApi({
                maxBookingsPerDay: parsedMax,
                bufferMinutes: parsedBuffer,
            });
            if (res?.success) {
                showToast("success", res.message || "Booking policy updated.");
                setReloadTick((t) => t + 1);
            }
        } catch (err) {
            showToast("danger", err.response?.data?.message || "Failed to update settings.");
        } finally {
            setBusy(false);
        }
    };

    const handleBlockDate = async () => {
        if (!selectedDate) return;
        try {
            setBusy(true);
            const res = await blockCalendarDateApi({ date: selectedDate, note: blockNote });
            if (res?.success) {
                showToast("success", res.message || `Blocked ${selectedDate}`);
                setReloadTick((t) => t + 1);
            }
        } catch (err) {
            showToast("danger", err.response?.data?.message || "Failed to block date.");
        } finally {
            setBusy(false);
        }
    };

    const handleUnblockDate = async (dateKeyToUnblock) => {
        try {
            setBusy(true);
            const res = await unblockCalendarDateApi(dateKeyToUnblock);
            if (res?.success) {
                showToast("success", res.message || `Unblocked ${dateKeyToUnblock}`);
                if (dateKeyToUnblock === selectedDate) {
                    setBlockNote("");
                }
                setReloadTick((t) => t + 1);
            }
        } catch (err) {
            showToast("danger", err.response?.data?.message || "Failed to unblock date.");
        } finally {
            setBusy(false);
        }
    };

    const handleStatusChange = async (booking, nextStatus) => {
        const bookingObj =
            typeof booking === "object" && booking !== null
                ? booking
                : bookings.find((b) => b._id === booking);
        if (!bookingObj) return;

        const currentStatus = normalizeBookingStatus(bookingObj.status);
        const normalizedNext = normalizeBookingStatus(nextStatus);

        if (currentStatus === "Completed" && normalizedNext !== "Completed") {
            showToast("warning", "Completed bookings cannot change status.");
            return;
        }
        if (
            normalizedNext === "Confirmed" &&
            (bookingObj.isLegacyMissingTime || !bookingObj.eventTime || !bookingObj.eventEndTime)
        ) {
            showToast(
                "warning",
                "Cannot confirm booking missing event times. Use Set Missing Times / Reschedule first."
            );
            return;
        }

        try {
            setBusy(true);
            const res = await updateBookingStatusApi(bookingObj._id, normalizedNext, {
                forceResend: true,
            });
            if (res?.success) {
                showToast("success", res.message || `Status updated to ${normalizedNext}`);
                setReloadTick((t) => t + 1);
                if (onBookingUpdated) onBookingUpdated();
            }
        } catch (err) {
            showToast("danger", err.response?.data?.message || "Failed to update booking status.");
        } finally {
            setBusy(false);
        }
    };

    const openEditTimes = (booking) => {
        setEditingTimeId(booking._id);
        setEditTimeForm({
            eventDate: booking.eventDateKey || "",
            eventTime: booking.eventTime || "",
            eventEndTime: booking.eventEndTime || "",
        });
    };

    const handleSaveTimes = async (e, bookingId) => {
        e.preventDefault();
        try {
            setBusy(true);
            const res = await updateBookingTimesApi(bookingId, editTimeForm);
            if (res?.success) {
                showToast("success", res.message || "Booking schedule updated.");
                setEditingTimeId(null);
                setReloadTick((t) => t + 1);
                if (onBookingUpdated) onBookingUpdated();
            }
        } catch (err) {
            showToast(
                "danger",
                err.response?.data?.message || "Failed to update booking start/end times."
            );
        } finally {
            setBusy(false);
        }
    };

    const formatReadableDate = (dateVal) => {
        if (!dateVal) return "-";
        const parsed = new Date(dateVal);
        if (Number.isNaN(parsed.getTime())) return String(dateVal);
        return parsed.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
    };

    return (
        <section className="mt-5" aria-label="Advanced Booking Calendar Management">
            {toast.show && (
                <div
                    className="position-fixed bottom-0 end-0 p-3"
                    style={{ zIndex: 1080 }}
                    role="status"
                    aria-live="polite"
                >
                    <div
                        className={`toast show align-items-center text-white border-0 shadow bg-${
                            toast.type === "danger"
                                ? "danger"
                                : toast.type === "warning"
                                ? "warning text-dark"
                                : "success"
                        }`}
                    >
                        <div className="d-flex">
                            <div className="toast-body fw-semibold">{toast.text}</div>
                            <button
                                type="button"
                                className={`btn-close ${
                                    toast.type === "warning" ? "" : "btn-close-white"
                                } me-2 m-auto`}
                                aria-label="Close notification"
                                onClick={() => setToast((prev) => ({ ...prev, show: false }))}
                            ></button>
                        </div>
                    </div>
                </div>
            )}

            <div className="card shadow-sm border-0">
                <div className="card-body p-4">
                    {/* Header & Capacity + Buffer Config */}
                    <div className="d-flex flex-column flex-xl-row justify-content-between align-items-start align-items-xl-center gap-3 mb-4 pb-3 border-bottom">
                        <div>
                            <h3 className="fw-bold mb-1">
                                <i className="bi bi-calendar-week me-2 text-danger" aria-hidden="true"></i>
                                Advanced Booking Calendar & Schedule
                            </h3>
                            <p className="text-muted small mb-0">
                                Manage event start/end times, resolve legacy scheduling warnings, configure inter-event buffer, and block/unblock dates.
                            </p>
                        </div>

                        <form
                            onSubmit={handleSaveSettings}
                            className="d-flex align-items-end gap-2 flex-wrap"
                        >
                            <div>
                                <label
                                    htmlFor="adminMaxBookingsInput"
                                    className="form-label small fw-semibold mb-1"
                                >
                                    Max Bookings / Day
                                </label>
                                <input
                                    id="adminMaxBookingsInput"
                                    type="number"
                                    min="1"
                                    max="50"
                                    className="form-control form-control-sm"
                                    style={{ width: "105px" }}
                                    value={capacityInput}
                                    onChange={(e) => setCapacityInput(e.target.value)}
                                    disabled={busy}
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="adminBufferMinutesInput"
                                    className="form-label small fw-semibold mb-1"
                                >
                                    Buffer Time (mins)
                                </label>
                                <input
                                    id="adminBufferMinutesInput"
                                    type="number"
                                    min="0"
                                    max="360"
                                    step="5"
                                    className="form-control form-control-sm"
                                    style={{ width: "110px" }}
                                    value={bufferInput}
                                    onChange={(e) => setBufferInput(e.target.value)}
                                    disabled={busy}
                                />
                            </div>
                            <button
                                type="submit"
                                className="btn btn-dark btn-sm"
                                disabled={busy}
                            >
                                Save Policy
                            </button>
                            <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                onClick={() => setReloadTick((t) => t + 1)}
                                disabled={loading || busy}
                            >
                                <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                                Refresh
                            </button>
                            <Link to="/admin/bookings" className="btn btn-outline-dark btn-sm">
                                <i className="bi bi-list-ul me-1" aria-hidden="true"></i>
                                All Bookings
                            </Link>
                        </form>
                    </div>

                    {totalConflictDates > 0 && (
                        <div className="alert alert-warning d-flex align-items-center gap-2 py-2 px-3 small mb-4">
                            <i className="bi bi-exclamation-triangle-fill fs-6" aria-hidden="true"></i>
                            <span>
                                <strong>{totalConflictDates}</strong> date(s) in this period have{" "}
                                <strong>legacy bookings missing an end time</strong> or{" "}
                                <strong>overlapping times</strong> (marked with a warning icon on the calendar). Use{" "}
                                <strong>Edit Times</strong> below to assign missing ending times.
                            </span>
                        </div>
                    )}

                    <div className="row g-4 align-items-start">
                        {/* Left Column: Monthly Calendar + Block Controls */}
                        <div className="col-lg-5">
                            <BookingCalendar
                                monthKey={monthKey}
                                daysMap={daysMap}
                                conflictsByDate={conflictsByDate}
                                todayKey={todayKey}
                                selectedDate={selectedDate}
                                maxBookingsPerDay={maxBookingsPerDay}
                                loading={loading}
                                error={error}
                                mode="admin"
                                onPrevMonth={() => setMonthKey((m) => shiftMonthKey(m, -1))}
                                onNextMonth={() => setMonthKey((m) => shiftMonthKey(m, 1))}
                                onJumpToday={() => {
                                    setMonthKey(getInitialMonthKey());
                                    setSelectedDate(todayKey);
                                }}
                                onSelectDate={handleSelectDate}
                                onRetry={() => setReloadTick((t) => t + 1)}
                            />

                            <div className="card bg-light border mt-3">
                                <div className="card-body p-3">
                                    <div className="d-flex justify-content-between align-items-center mb-2">
                                        <span className="fw-bold small">
                                            Date Controls: {selectedDate}
                                        </span>
                                        <span
                                            className={`badge ${
                                                selectedDayInfo.isBlocked
                                                    ? "bg-secondary"
                                                    : selectedDayInfo.status === "full"
                                                    ? "bg-danger"
                                                    : selectedDayInfo.status === "limited"
                                                    ? "bg-warning text-dark"
                                                    : "bg-success"
                                            }`}
                                        >
                                            {selectedDayInfo.isBlocked
                                                ? "Manually Blocked"
                                                : `${selectedDayInfo.activeBookings}/${selectedDayInfo.maxBookingsPerDay} Active (${bufferMinutes}m buffer)`}
                                        </span>
                                    </div>

                                    <label
                                        htmlFor="adminBlockNoteInput"
                                        className="form-label small text-muted mb-1"
                                    >
                                        Block Reason / Studio Note (Optional)
                                    </label>
                                    <input
                                        id="adminBlockNoteInput"
                                        type="text"
                                        className="form-control form-control-sm mb-2"
                                        placeholder="e.g. Outstation wedding shoot / Studio holiday"
                                        value={blockNote}
                                        onChange={(e) => setBlockNote(e.target.value)}
                                        maxLength={300}
                                        disabled={busy}
                                    />

                                    <div className="d-flex gap-2 flex-wrap">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-danger"
                                            onClick={handleBlockDate}
                                            disabled={busy}
                                        >
                                            <i className="bi bi-lock me-1" aria-hidden="true"></i>
                                            {selectedDayInfo.isBlocked
                                                ? "Update Block Note"
                                                : "Block This Date"}
                                        </button>

                                        {selectedDayInfo.isBlocked && (
                                            <button
                                                type="button"
                                                className="btn btn-sm btn-success"
                                                onClick={() => handleUnblockDate(selectedDate)}
                                                disabled={busy}
                                            >
                                                <i className="bi bi-unlock me-1" aria-hidden="true"></i>
                                                Unblock Date
                                            </button>
                                        )}
                                    </div>

                                    {blockedDates.length > 0 && (
                                        <div className="mt-3 pt-2 border-top">
                                            <p className="small fw-semibold mb-1">
                                                Blocked Dates This Month ({blockedDates.length})
                                            </p>
                                            <div className="d-flex flex-wrap gap-1">
                                                {blockedDates.map((bd) => (
                                                    <span
                                                        key={bd._id || bd.dateKey}
                                                        className="badge bg-white text-dark border d-inline-flex align-items-center gap-1"
                                                    >
                                                        <span>{bd.dateKey}</span>
                                                        <button
                                                            type="button"
                                                            className="btn-close"
                                                            style={{ fontSize: "0.55rem" }}
                                                            aria-label={`Unblock ${bd.dateKey}`}
                                                            onClick={() => handleUnblockDate(bd.dateKey)}
                                                            disabled={busy}
                                                        ></button>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Right Column: Day / Week Inspector, Time Editor & Conflicts */}
                        <div className="col-lg-7">
                            <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start align-items-sm-center gap-2 mb-3">
                                <div>
                                    <h5 className="fw-bold mb-0">
                                        {viewMode === "day"
                                            ? `Bookings on ${selectedDate}`
                                            : `Week: ${weekRange.startKey} to ${weekRange.endKey}`}
                                    </h5>
                                    <small className="text-muted">
                                        {visibleBookings.length} matching{" "}
                                        {visibleBookings.length === 1 ? "booking" : "bookings"}
                                    </small>
                                </div>

                                <div
                                    className="btn-group btn-group-sm"
                                    role="group"
                                    aria-label="Booking timeframe view"
                                >
                                    <button
                                        type="button"
                                        className={`btn ${
                                            viewMode === "day" ? "btn-dark" : "btn-outline-dark"
                                        }`}
                                        onClick={() => setViewMode("day")}
                                    >
                                        Daily View
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn ${
                                            viewMode === "week" ? "btn-dark" : "btn-outline-dark"
                                        }`}
                                        onClick={() => setViewMode("week")}
                                    >
                                        Weekly View
                                    </button>
                                </div>
                            </div>

                            {selectedDayConflicts && (
                                <div className="alert alert-danger py-2 px-3 small mb-3">
                                    <i className="bi bi-exclamation-octagon-fill me-2" aria-hidden="true"></i>
                                    {selectedDayConflicts.hasOverlaps
                                        ? "Overlapping active bookings detected on this date! Please review and adjust event times."
                                        : "Legacy booking missing ending time on this date — update its schedule below to verify availability."}
                                </div>
                            )}

                            {/* Status Filter Buttons */}
                            <div
                                className="d-flex flex-wrap gap-2 mb-3"
                                role="group"
                                aria-label="Filter bookings by status"
                            >
                                {["All", "Pending", "Confirmed", "Completed", "Cancelled"].map((st) => (
                                    <button
                                        key={st}
                                        type="button"
                                        className={`btn btn-sm rounded-pill px-3 ${
                                            statusFilter === st ? "btn-dark" : "btn-outline-secondary"
                                        }`}
                                        onClick={() => setStatusFilter(st)}
                                    >
                                        {st}
                                    </button>
                                ))}
                            </div>

                            {loading ? (
                                <div className="py-4 text-center text-muted">
                                    <div className="spinner-border spinner-border-sm me-2" role="status"></div>
                                    Loading schedule...
                                </div>
                            ) : visibleBookings.length === 0 ? (
                                <div className="alert alert-light border text-center py-4 mb-0">
                                    <i className="bi bi-calendar2-check fs-2 text-muted d-block mb-2" aria-hidden="true"></i>
                                    <p className="fw-semibold mb-1">No bookings for this selection</p>
                                    <p className="small text-muted mb-0">
                                        Try selecting another date, switching to Weekly View, or clearing the status filter.
                                    </p>
                                </div>
                            ) : (
                                <div className="d-flex flex-column gap-3">
                                    {visibleBookings.map((booking) => {
                                        const isEditingThis = editingTimeId === booking._id;
                                        return (
                                            <div key={booking._id} className="card border shadow-sm">
                                                <div className="card-body p-3">
                                                    <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
                                                        <div>
                                                            <h6 className="fw-bold mb-0">{booking.name}</h6>
                                                            <small className="text-muted">
                                                                {booking.email} • {booking.phone}
                                                            </small>
                                                        </div>

                                                        <div className="d-flex align-items-center gap-1 flex-wrap">
                                                            {booking.isLegacyMissingTime && (
                                                                <span className="badge bg-warning text-dark">
                                                                    Legacy: Missing Time Window
                                                                </span>
                                                            )}
                                                            <span
                                                                className={`badge ${
                                                                    STATUS_BADGE_CLASS[booking.status] ||
                                                                    "bg-secondary"
                                                                }`}
                                                            >
                                                                {booking.status}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="row g-2 small mb-2">
                                                        <div className="col-sm-6">
                                                            <strong>Event Type:</strong> {booking.eventType}
                                                        </div>
                                                        <div className="col-sm-6">
                                                            <strong>Package:</strong>{" "}
                                                            {booking.packageName || "Custom / Not selected"}
                                                        </div>
                                                        <div className="col-sm-6">
                                                            <strong>Event Date:</strong>{" "}
                                                            {formatReadableDate(booking.eventDate)}
                                                        </div>
                                                        <div className="col-sm-6">
                                                            <strong>Start / End Time:</strong>{" "}
                                                            {booking.eventTime && booking.eventEndTime ? (
                                                                <span className="badge bg-info-subtle text-dark border">
                                                                    {booking.eventTime} – {booking.eventEndTime}
                                                                </span>
                                                            ) : booking.eventTime ? (
                                                                <span className="badge bg-warning-subtle text-dark border">
                                                                    Start: {booking.eventTime} (End missing)
                                                                </span>
                                                            ) : (
                                                                <span className="badge bg-danger-subtle text-dark border">
                                                                    Not specified (Legacy)
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="col-12">
                                                            <strong>Location:</strong> {booking.location}
                                                        </div>
                                                        {booking.message && (
                                                            <div className="col-12 text-muted">
                                                                <strong>Message:</strong> {booking.message}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Inline Admin Time Editor */}
                                                    {isEditingThis && (
                                                        <form
                                                            onSubmit={(e) => handleSaveTimes(e, booking._id)}
                                                            className="bg-light border rounded p-2 mb-2"
                                                        >
                                                            <div className="row g-2 align-items-end">
                                                                <div className="col-sm-4">
                                                                    <label className="form-label small mb-1 fw-semibold">
                                                                        Event Date
                                                                    </label>
                                                                    <input
                                                                        type="date"
                                                                        className="form-control form-control-sm"
                                                                        value={editTimeForm.eventDate}
                                                                        onChange={(e) =>
                                                                            setEditTimeForm((prev) => ({
                                                                                ...prev,
                                                                                eventDate: e.target.value,
                                                                            }))
                                                                        }
                                                                        required
                                                                    />
                                                                </div>
                                                                <div className="col-sm-4">
                                                                    <label className="form-label small mb-1 fw-semibold">
                                                                        Starting Time
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        placeholder="09:00 AM"
                                                                        value={editTimeForm.eventTime}
                                                                        onChange={(e) =>
                                                                            setEditTimeForm((prev) => ({
                                                                                ...prev,
                                                                                eventTime: e.target.value,
                                                                            }))
                                                                        }
                                                                        required
                                                                    />
                                                                </div>
                                                                <div className="col-sm-4">
                                                                    <label className="form-label small mb-1 fw-semibold">
                                                                        Ending Time
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        placeholder="01:00 PM"
                                                                        value={editTimeForm.eventEndTime}
                                                                        onChange={(e) =>
                                                                            setEditTimeForm((prev) => ({
                                                                                ...prev,
                                                                                eventEndTime: e.target.value,
                                                                            }))
                                                                        }
                                                                        required
                                                                    />
                                                                </div>
                                                            </div>
                                                            <div className="d-flex gap-2 mt-2">
                                                                <button
                                                                    type="submit"
                                                                    className="btn btn-sm btn-success"
                                                                    disabled={busy}
                                                                >
                                                                    Save Times
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-outline-secondary"
                                                                    onClick={() => setEditingTimeId(null)}
                                                                    disabled={busy}
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        </form>
                                                    )}

                                                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 pt-2 border-top">
                                                        {(() => {
                                                            const bStatus = normalizeBookingStatus(booking.status);
                                                            const isActiveStatus =
                                                                bStatus === "Pending" || bStatus === "Confirmed";
                                                            return (
                                                                <>
                                                                    <div className="d-flex flex-wrap gap-2">
                                                                        {bStatus === "Pending" && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-success btn-sm"
                                                                                onClick={() =>
                                                                                    handleStatusChange(booking, "Confirmed")
                                                                                }
                                                                                disabled={busy}
                                                                            >
                                                                                <i
                                                                                    className="bi bi-check2-circle me-1"
                                                                                    aria-hidden="true"
                                                                                ></i>
                                                                                Confirm
                                                                            </button>
                                                                        )}
                                                                        {isActiveStatus && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-warning text-dark btn-sm"
                                                                                onClick={() =>
                                                                                    handleStatusChange(booking, "Cancelled")
                                                                                }
                                                                                disabled={busy}
                                                                            >
                                                                                Cancel
                                                                            </button>
                                                                        )}
                                                                        {isActiveStatus && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-dark btn-sm"
                                                                                onClick={() => openEditTimes(booking)}
                                                                                disabled={busy}
                                                                            >
                                                                                <i
                                                                                    className="bi bi-clock-history me-1"
                                                                                    aria-hidden="true"
                                                                                ></i>
                                                                                {booking.isLegacyMissingTime
                                                                                    ? "Set Missing Times"
                                                                                    : "Reschedule"}
                                                                            </button>
                                                                        )}
                                                                    </div>

                                                                    <div className="d-flex align-items-center gap-2">
                                                                        <small className="text-muted">Status:</small>
                                                                        <select
                                                                            className="form-select form-select-sm"
                                                                            style={{ width: "145px" }}
                                                                            aria-label={`Change status for ${booking.name}`}
                                                                            value={bStatus}
                                                                            disabled={busy || !isActiveStatus}
                                                                            onChange={(e) =>
                                                                                handleStatusChange(
                                                                                    booking,
                                                                                    e.target.value
                                                                                )
                                                                            }
                                                                        >
                                                                            {isActiveStatus ? (
                                                                                BOOKING_STATUSES.map((st) => (
                                                                                    <option key={st} value={st}>
                                                                                        {st}
                                                                                    </option>
                                                                                ))
                                                                            ) : (
                                                                                <option value={bStatus}>
                                                                                    {bStatus}
                                                                                </option>
                                                                            )}
                                                                        </select>
                                                                    </div>
                                                                </>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

export default AdminBookingCalendar;
