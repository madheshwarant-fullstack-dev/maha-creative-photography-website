import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import {
    API_URL,
    updateBookingStatusApi,
    updateBookingTimesApi,
    fetchBookingPaymentsApi,
    fetchAdminPaymentsApi,
} from "../../services/api";
import {
    formatInr,
    normalizePaymentStatusKey,
    getPaymentBadgeMeta,
    getBookingBadgeMeta,
} from "../../utils/razorpay";

const BOOKING_STATUSES = ["Pending", "Confirmed", "Completed", "Cancelled"];

const normalizeBookingStatus = (rawStatus) => {
    const clean = String(rawStatus || "").trim().toLowerCase();
    const matched = BOOKING_STATUSES.find((s) => s.toLowerCase() === clean);
    return matched || "Pending";
};

const STATUS_BADGE = {
    Pending: "bg-warning text-dark",
    Confirmed: "bg-primary",
    Completed: "bg-success",
    Cancelled: "bg-danger",
};

const getEligibleActions = (status) => {
    const normalized = normalizeBookingStatus(status);
    return {
        canConfirm: normalized === "Pending",
        canCancel: normalized === "Pending" || normalized === "Confirmed",
        canReschedule: normalized === "Pending" || normalized === "Confirmed",
        canViewDetails: true,
        canDelete: normalized === "Cancelled" || normalized === "Completed" || normalized === "Pending" || normalized === "Confirmed",
        canChangeStatusDropdown: normalized === "Pending" || normalized === "Confirmed",
    };
};

const hasCompleteEventTimes = (booking) => {
    if (!booking) return false;
    return (
        !booking.isLegacyMissingTime &&
        Boolean(String(booking.eventTime || "").trim()) &&
        Boolean(String(booking.eventEndTime || "").trim())
    );
};

function Bookings() {
    const location = useLocation();
    const initialStatusFilter = useMemo(() => {
        const raw = new URLSearchParams(location.search).get("status");
        if (!raw) return "All";
        const matched = BOOKING_STATUSES.find(
            (s) => s.toLowerCase() === raw.trim().toLowerCase()
        );
        return matched || "All";
    }, [location.search]);

    const [bookings, setBookings] = useState([]);
    const [paymentsByBooking, setPaymentsByBooking] = useState({});
    const [bufferMinutes, setBufferMinutes] = useState(0);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);
    const [error, setError] = useState("");
    const [conflictAlert, setConflictAlert] = useState("");

    // Overview filter & search state
    const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
    const [paymentFilter, setPaymentFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");

    // Toast feedback (non-blocking replacement for alert)
    const [toast, setToast] = useState({ show: false, type: "success", text: "" });
    const toastTimerRef = useRef(null);

    // Modals using native <dialog>
    const detailDialogRef = useRef(null);
    const rescheduleDialogRef = useRef(null);
    const cancelDialogRef = useRef(null);
    const deleteDialogRef = useRef(null);

    const [activeDetailBooking, setActiveDetailBooking] = useState(null);
    const [detailPayments, setDetailPayments] = useState([]);
    const [detailPaymentsLoading, setDetailPaymentsLoading] = useState(false);

    const [rescheduleBooking, setRescheduleBooking] = useState(null);
    const [rescheduleForm, setRescheduleForm] = useState({
        eventDate: "",
        eventTime: "",
        eventEndTime: "",
    });
    const [rescheduleError, setRescheduleError] = useState("");
    const [rescheduleSaving, setRescheduleSaving] = useState(false);

    const [cancelTarget, setCancelTarget] = useState(null);
    const [cancelReason, setCancelReason] = useState("");
    const [cancelSaving, setCancelSaving] = useState(false);

    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleteSaving, setDeleteSaving] = useState(false);

    const showToast = useCallback((type, text) => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ show: true, type, text });
        toastTimerRef.current = setTimeout(() => {
            setToast((prev) => ({ ...prev, show: false }));
        }, 5000);
    }, []);

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    // Fallback light-dismiss for browsers without <dialog closedby="any"> support (e.g. Safari)
    useEffect(() => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        const dialogs = [
            detailDialogRef.current,
            rescheduleDialogRef.current,
            cancelDialogRef.current,
            deleteDialogRef.current,
        ].filter(Boolean);
        if (dialogs.length === 0) return;

        const cleanups = dialogs.map((dialog) => {
            const isOutside = (e) => {
                const rect = dialog.getBoundingClientRect();
                return (
                    e.clientX < rect.left ||
                    e.clientX > rect.right ||
                    e.clientY < rect.top ||
                    e.clientY > rect.bottom
                );
            };
            let pressedOutside = false;
            const onDown = (e) => {
                pressedOutside = isOutside(e);
            };
            const onUp = (e) => {
                if (pressedOutside && isOutside(e)) {
                    dialog.close();
                }
                pressedOutside = false;
            };
            dialog.addEventListener("pointerdown", onDown);
            dialog.addEventListener("pointerup", onUp);
            return () => {
                dialog.removeEventListener("pointerdown", onDown);
                dialog.removeEventListener("pointerup", onUp);
            };
        });

        return () => cleanups.forEach((fn) => fn());
    }, []);

    // ================= FETCH BOOKINGS =================
    const fetchBookings = useCallback(async () => {
        try {
            setLoading(true);
            setError("");

            const token = localStorage.getItem("token");
            const [response, adminPaymentsData] = await Promise.all([
                fetch(`${API_URL}/api/bookings`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                }),
                fetchAdminPaymentsApi().catch(() => ({ success: false, payments: [] })),
            ]);

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || "Failed to fetch bookings");
            }

            if (data.success) {
                const list = (Array.isArray(data.bookings) ? data.bookings : []).map((b) => ({
                    ...b,
                    status: normalizeBookingStatus(b.status),
                }));
                setBookings(list);
                if (typeof data.bufferMinutes === "number") {
                    setBufferMinutes(data.bufferMinutes);
                }
            } else {
                setError(data.message || "Unable to load bookings");
            }

            const grouped = {};
            const allTx = Array.isArray(adminPaymentsData?.payments)
                ? adminPaymentsData.payments
                : [];
            for (const tx of allTx) {
                const bId = String(tx.bookingId?._id || tx.bookingId || "");
                if (!bId) continue;
                if (!grouped[bId]) grouped[bId] = [];
                grouped[bId].push(tx);
            }
            setPaymentsByBooking(grouped);
        } catch (err) {
            console.error("Fetch bookings error:", err);
            setError(
                err.message === "Admin access required."
                    ? "Admin access required."
                    : err.message === "Invalid or expired token."
                    ? "Session expired. Please login again."
                    : err.message || "Unable to connect to server"
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        Promise.resolve().then(() => {
            fetchBookings();
        });
    }, [fetchBookings]);

    // ================= OVERVIEW STATS =================
    const overviewCounts = useMemo(() => {
        return bookings.reduce(
            (acc, item) => {
                const st = normalizeBookingStatus(item.status);
                acc.total += 1;
                if (st === "Pending") acc.pending += 1;
                else if (st === "Confirmed") acc.confirmed += 1;
                else if (st === "Completed") acc.completed += 1;
                else if (st === "Cancelled") acc.cancelled += 1;

                const totalAmt =
                    Math.max(
                        0,
                        Number(item.totalAmount) > 0
                            ? Number(item.totalAmount)
                            : Number(item.packagePrice || 0)
                    ) || 0;
                const paidAmt = Math.max(0, Number(item.paidAmount || 0) || 0);
                const remainingAmt =
                    item.remainingAmount !== undefined && item.remainingAmount !== null
                        ? Math.max(0, Number(item.remainingAmount) || 0)
                        : Math.max(0, totalAmt - paidAmt);

                const normPay = normalizePaymentStatusKey(item.paymentStatus, paidAmt, remainingAmt);
                acc.collectedRevenue += paidAmt;
                if (item.status !== "Cancelled" && normPay !== "Refunded") {
                    acc.outstandingBalance += remainingAmt;
                }
                if (normPay === "Fully Paid") acc.paidCount += 1;
                else if (normPay === "Partially Paid") acc.partialPaidCount += 1;

                return acc;
            },
            {
                total: 0,
                pending: 0,
                confirmed: 0,
                completed: 0,
                cancelled: 0,
                collectedRevenue: 0,
                outstandingBalance: 0,
                paidCount: 0,
                partialPaidCount: 0,
            }
        );
    }, [bookings]);

    const filteredBookings = useMemo(() => {
        const term = searchQuery.trim().toLowerCase();
        return bookings.filter((b) => {
            const normalizedStatus = normalizeBookingStatus(b.status);
            if (statusFilter !== "All" && normalizedStatus !== statusFilter) {
                return false;
            }
            const paidAmt = Math.max(0, Number(b.paidAmount || 0) || 0);
            const totalAmt =
                Math.max(
                    0,
                    Number(b.totalAmount) > 0
                        ? Number(b.totalAmount)
                        : Number(b.packagePrice || 0)
                ) || 0;
            const remAmt = Math.max(0, Number(b.remainingAmount ?? totalAmt - paidAmt) || 0);
            const normPayStatus = normalizePaymentStatusKey(b.paymentStatus, paidAmt, remAmt);
            if (paymentFilter !== "All" && normPayStatus !== paymentFilter) {
                return false;
            }
            if (!term) return true;
            return (
                String(b._id || "").toLowerCase().includes(term) ||
                String(b.name || "").toLowerCase().includes(term) ||
                String(b.email || "").toLowerCase().includes(term) ||
                String(b.phone || "").toLowerCase().includes(term) ||
                String(b.eventType || "").toLowerCase().includes(term) ||
                String(b.packageName || "").toLowerCase().includes(term) ||
                String(b.location || "").toLowerCase().includes(term) ||
                String(b.eventDateKey || "").toLowerCase().includes(term) ||
                String(b.razorpayPaymentId || "").toLowerCase().includes(term)
            );
        });
    }, [bookings, statusFilter, paymentFilter, searchQuery]);

    // ================= UPDATE STATUS =================
    const updateStatus = async (booking, targetStatus, extra = {}) => {
        const id = typeof booking === "string" ? booking : booking?._id;
        const targetObj =
            typeof booking === "object" && booking !== null
                ? booking
                : bookings.find((b) => b._id === id);

        if (!id || !targetObj) return false;

        const nextStatus = normalizeBookingStatus(targetStatus);
        const currentStatus = normalizeBookingStatus(targetObj.status);

        // Guard completed records cleanly before calling API (backend enforces too)
        if (currentStatus === "Completed" && nextStatus !== "Completed") {
            const msg = "Completed bookings are finalized and cannot change status.";
            setConflictAlert(msg);
            showToast("warning", msg);
            return false;
        }

        // Guard legacy missing-time bookings before confirming
        if (nextStatus === "Confirmed" && !hasCompleteEventTimes(targetObj)) {
            const msg =
                "Cannot confirm a legacy booking missing starting or ending time. Use Reschedule to assign valid times first.";
            setConflictAlert(msg);
            showToast("warning", msg);
            return false;
        }

        try {
            setBusyId(id);
            setConflictAlert("");

            const data = await updateBookingStatusApi(id, nextStatus, {
                forceResend: true,
                ...extra,
            });

            if (!data?.success || !data.booking) {
                throw new Error(data?.message || "Failed to update booking status.");
            }

            const updatedRecord = {
                ...data.booking,
                status: normalizeBookingStatus(data.booking.status),
            };

            // Update React state directly from verified backend response
            setBookings((prev) =>
                prev.map((item) => (item._id === id ? updatedRecord : item))
            );
            setActiveDetailBooking((prev) =>
                prev && prev._id === id ? updatedRecord : prev
            );

            const emailNote =
                data.emailDelivery?.queued || data.emailDelivery?.clientSent
                    ? ` Email notification queued for ${data.emailDelivery.recipient || updatedRecord.email || "client"}.`
                    : "";

            showToast("success", `Booking status updated to ${updatedRecord.status}.${emailNote}`);
            return true;
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                err.message ||
                "Failed to update booking status.";
            setConflictAlert(msg);
            showToast("danger", msg);
            return false;
        } finally {
            setBusyId(null);
        }
    };

    // ================= MODALS =================
    const openDetailModal = async (booking) => {
        setActiveDetailBooking(booking);
        setDetailPayments([]);
        if (detailDialogRef.current && !detailDialogRef.current.open) {
            detailDialogRef.current.showModal();
        }
        try {
            setDetailPaymentsLoading(true);
            const data = await fetchBookingPaymentsApi(booking._id);
            if (data?.success && Array.isArray(data.payments)) {
                setDetailPayments(data.payments);
            }
        } catch {
            // Silently fall back to booking-level payment fields
        } finally {
            setDetailPaymentsLoading(false);
        }
    };

    const closeDetailModal = () => {
        if (detailDialogRef.current?.open) {
            detailDialogRef.current.close();
        }
        setActiveDetailBooking(null);
        setDetailPayments([]);
    };

    const openRescheduleModal = (booking) => {
        if (!getEligibleActions(booking.status).canReschedule) return;
        setRescheduleBooking(booking);
        setRescheduleError("");
        setRescheduleForm({
            eventDate:
                booking.eventDateKey ||
                (booking.eventDate ? new Date(booking.eventDate).toISOString().slice(0, 10) : ""),
            eventTime: booking.eventTime || "",
            eventEndTime: booking.eventEndTime || "",
        });
        if (rescheduleDialogRef.current && !rescheduleDialogRef.current.open) {
            rescheduleDialogRef.current.showModal();
        }
    };

    const closeRescheduleModal = () => {
        if (rescheduleDialogRef.current?.open) {
            rescheduleDialogRef.current.close();
        }
        setRescheduleBooking(null);
        setRescheduleError("");
    };

    const handleSaveReschedule = async (e) => {
        e.preventDefault();
        if (!rescheduleBooking) return;

        try {
            setRescheduleSaving(true);
            setRescheduleError("");
            setConflictAlert("");

            const res = await updateBookingTimesApi(rescheduleBooking._id, rescheduleForm);
            if (!res?.success || !res.booking) {
                throw new Error(res?.message || "Unable to reschedule booking.");
            }

            const updatedRecord = {
                ...res.booking,
                status: normalizeBookingStatus(res.booking.status),
            };

            setBookings((prev) =>
                prev.map((item) => (item._id === updatedRecord._id ? updatedRecord : item))
            );
            setActiveDetailBooking((prev) =>
                prev && prev._id === updatedRecord._id ? updatedRecord : prev
            );

            const emailMsg = res.emailDelivery?.queued
                ? " Updated schedule email queued for client."
                : "";
            showToast("success", `${res.message || "Booking rescheduled."}${emailMsg}`);
            closeRescheduleModal();
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                err.message ||
                "Unable to reschedule booking.";
            setRescheduleError(msg);
        } finally {
            setRescheduleSaving(false);
        }
    };

    const openCancelModal = (booking) => {
        if (!getEligibleActions(booking.status).canCancel) return;
        setCancelTarget(booking);
        setCancelReason("");
        if (cancelDialogRef.current && !cancelDialogRef.current.open) {
            cancelDialogRef.current.showModal();
        }
    };

    const closeCancelModal = () => {
        if (cancelDialogRef.current?.open) {
            cancelDialogRef.current.close();
        }
        setCancelTarget(null);
        setCancelReason("");
    };

    const handleConfirmCancel = async (e) => {
        e.preventDefault();
        if (!cancelTarget) return;
        setCancelSaving(true);
        const ok = await updateStatus(cancelTarget, "Cancelled", {
            cancellationReason: cancelReason.trim(),
        });
        setCancelSaving(false);
        if (ok) {
            closeCancelModal();
        }
    };

    const openDeleteModal = (booking) => {
        setDeleteTarget(booking);
        if (deleteDialogRef.current && !deleteDialogRef.current.open) {
            deleteDialogRef.current.showModal();
        }
    };

    const closeDeleteModal = () => {
        if (deleteDialogRef.current?.open) {
            deleteDialogRef.current.close();
        }
        setDeleteTarget(null);
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        const targetId = deleteTarget._id;
        try {
            setDeleteSaving(true);
            setBusyId(targetId);
            const token = localStorage.getItem("token");
            const response = await fetch(`${API_URL}/api/bookings/${targetId}`, {
                method: "DELETE",
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            });
            const data = await response.json();

            if (!response.ok || !data?.success) {
                throw new Error(data?.message || "Failed to delete booking");
            }

            setBookings((prev) => prev.filter((item) => item._id !== targetId));
            setActiveDetailBooking((prev) =>
                prev && prev._id === targetId ? null : prev
            );

            showToast("success", "Booking deleted successfully.");
            closeDeleteModal();
        } catch (err) {
            showToast("danger", err.message || "Unable to connect to server");
        } finally {
            setDeleteSaving(false);
            setBusyId(null);
        }
    };

    // ================= FORMATTERS =================
    const formatDate = (date) => {
        if (!date) return "-";
        return new Date(date).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
    };

    const renderTimeBadge = (booking) => {
        if (booking.eventTime && booking.eventEndTime && !booking.isLegacyMissingTime) {
            return (
                <span className="badge bg-info-subtle text-dark border">
                    {booking.eventTime} – {booking.eventEndTime}
                </span>
            );
        }
        if (booking.eventTime) {
            return (
                <span className="badge bg-warning text-dark">
                    Legacy · {booking.eventTime} (Missing End Time)
                </span>
            );
        }
        return (
            <span className="badge bg-warning text-dark">
                Legacy · Missing Times
            </span>
        );
    };

    // ================= RENDER =================
    return (
        <div className="container py-5">
            {/* Non-blocking Toast */}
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

            {/* Header */}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
                <div>
                    <div className="d-flex align-items-center gap-2 mb-1">
                        <Link to="/admin/dashboard" className="btn btn-sm btn-outline-dark">
                            <i className="bi bi-arrow-left me-1" aria-hidden="true"></i>
                            Back to Dashboard
                        </Link>
                        {bufferMinutes > 0 && (
                            <span className="badge bg-light text-dark border">
                                {bufferMinutes}m Buffer Enforced
                            </span>
                        )}
                    </div>
                    <h1 className="fw-bold mb-1">Admin Bookings Management</h1>
                    <p className="text-muted mb-0">
                        Review customer requests, confirm schedules, reschedule times safely, and prevent overlapping conflicts.
                    </p>
                </div>

                <div className="d-flex gap-2 flex-wrap">
                    <Link to="/admin/booking-calendar" className="btn btn-outline-dark">
                        <i className="bi bi-calendar-week me-2" aria-hidden="true"></i>
                        Booking Calendar
                    </Link>
                    <button
                        type="button"
                        className="btn btn-dark"
                        onClick={fetchBookings}
                        disabled={loading}
                    >
                        <i className="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>
                        Refresh
                    </button>
                </div>
            </div>

            {/* Error & Conflict Alerts */}
            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                </div>
            )}

            {conflictAlert && (
                <div
                    className="alert alert-danger d-flex justify-content-between align-items-start gap-2"
                    role="alert"
                >
                    <div>
                        <i className="bi bi-exclamation-octagon-fill me-2" aria-hidden="true"></i>
                        <strong>Booking Validation / Conflict:</strong> {conflictAlert}
                    </div>
                    <button
                        type="button"
                        className="btn-close"
                        aria-label="Dismiss alert"
                        onClick={() => setConflictAlert("")}
                    ></button>
                </div>
            )}

            {/* Booking Overview Cards */}
            {!loading && !error && (
                <>
                    <div className="row g-3 mb-3">
                        {[
                            { label: "Total Bookings", key: "All", count: overviewCounts.total, badge: "bg-dark" },
                            { label: "Pending Requests", key: "Pending", count: overviewCounts.pending, badge: "bg-warning text-dark" },
                            { label: "Confirmed", key: "Confirmed", count: overviewCounts.confirmed, badge: "bg-primary" },
                            { label: "Completed", key: "Completed", count: overviewCounts.completed, badge: "bg-success" },
                            { label: "Cancelled", key: "Cancelled", count: overviewCounts.cancelled, badge: "bg-danger" },
                        ].map((stat) => {
                            const isSelected = statusFilter === stat.key;
                            return (
                                <div className="col-6 col-md-4 col-lg" key={stat.key}>
                                    <button
                                        type="button"
                                        onClick={() => setStatusFilter(stat.key)}
                                        className={`card w-100 h-100 text-start border shadow-sm ${
                                            isSelected ? "border-dark border-2 bg-light" : "border-0"
                                        }`}
                                    >
                                        <div className="card-body p-3">
                                            <div className="d-flex justify-content-between align-items-center mb-1">
                                                <span className="small text-muted fw-semibold">
                                                    {stat.label}
                                                </span>
                                                <span className={`badge ${stat.badge}`}>{stat.key}</span>
                                            </div>
                                            <h3 className="fw-bold mb-0">{stat.count}</h3>
                                        </div>
                                    </button>
                                </div>
                            );
                        })}
                    </div>

                    {/* Razorpay Payment Summary Banner */}
                    <div className="row g-3 mb-4">
                        <div className="col-6 col-md-3">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body p-3">
                                    <span className="small text-muted d-block">Revenue Collected</span>
                                    <h5 className="fw-bold text-success mb-0">
                                        {formatInr(overviewCounts.collectedRevenue)}
                                    </h5>
                                </div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body p-3">
                                    <span className="small text-muted d-block">Pending Balance</span>
                                    <h5 className="fw-bold text-danger mb-0">
                                        {formatInr(overviewCounts.outstandingBalance)}
                                    </h5>
                                </div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body p-3">
                                    <span className="small text-muted d-block">Fully Paid Bookings</span>
                                    <h5 className="fw-bold mb-0">{overviewCounts.paidCount}</h5>
                                </div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body p-3">
                                    <span className="small text-muted d-block">Partially Paid Bookings</span>
                                    <h5 className="fw-bold text-info mb-0">{overviewCounts.partialPaidCount}</h5>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* Search & Filter Toolbar */}
            {!loading && !error && bookings.length > 0 && (
                <div className="card shadow-sm border-0 mb-4">
                    <div className="card-body p-3">
                        <div className="row g-2 align-items-center">
                            <div className="col-md-4">
                                <div className="input-group input-group-sm">
                                    <span className="input-group-text bg-white">
                                        <i className="bi bi-search" aria-hidden="true"></i>
                                    </span>
                                    <input
                                        type="search"
                                        className="form-control"
                                        aria-label="Search customer bookings"
                                        placeholder="Search client, booking ID, package, payment ID..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            className="btn btn-outline-secondary"
                                            onClick={() => setSearchQuery("")}
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="col-md-3">
                                <select
                                    className="form-select form-select-sm"
                                    aria-label="Filter by payment status"
                                    value={paymentFilter}
                                    onChange={(e) => setPaymentFilter(e.target.value)}
                                >
                                    <option value="All">All Payment Statuses</option>
                                    <option value="Fully Paid">Fully Paid</option>
                                    <option value="Partially Paid">Partially Paid</option>
                                    <option value="Pending">Payment Pending</option>
                                    <option value="Failed">Payment Failed</option>
                                    <option value="Refunded">Refunded</option>
                                </select>
                            </div>
                            <div className="col-md-5 d-flex flex-wrap gap-1 justify-content-md-end">
                                {["All", ...BOOKING_STATUSES].map((st) => (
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
                        </div>
                    </div>
                </div>
            )}

            {/* Bookings List Card */}
            <div className="card shadow-sm border-0">
                <div className="card-body">
                    {loading ? (
                        <div className="text-center py-5">
                            <div className="spinner-border" role="status">
                                <span className="visually-hidden">Loading...</span>
                            </div>
                            <p className="mt-3 text-muted">Loading bookings...</p>
                        </div>
                    ) : filteredBookings.length === 0 ? (
                        <div className="alert alert-info text-center mb-0">
                            {bookings.length === 0
                                ? "No customer bookings found."
                                : "No bookings match the selected filter or search query."}
                        </div>
                    ) : (
                        <>
                            {/* DESKTOP TABLE */}
                            <div className="d-none d-md-block">
                                <div className="table-responsive">
                                    <table className="table table-hover align-middle mb-0">
                                        <thead>
                                            <tr>
                                                <th>#</th>
                                                <th>Customer</th>
                                                <th>Event</th>
                                                <th>Package</th>
                                                <th>Payment</th>
                                                <th>Date &amp; Time Window</th>
                                                <th>Status</th>
                                                <th>Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredBookings.map((booking, index) => {
                                                const isRowBusy = busyId === booking._id;
                                                const status = normalizeBookingStatus(booking.status);
                                                const actions = getEligibleActions(status);
                                                const timesComplete = hasCompleteEventTimes(booking);

                                                return (
                                                    <tr key={booking._id}>
                                                        <td>{index + 1}</td>

                                                        <td>
                                                            <strong>{booking.name}</strong>
                                                            <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                                ID: <code>{booking._id.slice(-8)}</code>
                                                            </div>
                                                            <small className="text-muted d-block">
                                                                {booking.email}
                                                            </small>
                                                            <small className="text-muted">
                                                                {booking.phone}
                                                            </small>
                                                        </td>

                                                        <td>
                                                            <strong>{booking.eventType}</strong>
                                                            {booking.location && (
                                                                <small className="text-muted d-block">
                                                                    <i className="bi bi-geo-alt me-1" aria-hidden="true"></i>
                                                                    {booking.location}
                                                                </small>
                                                            )}
                                                        </td>

                                                        <td>
                                                            {booking.packageName ? (
                                                                <>
                                                                    <strong>{booking.packageName}</strong>
                                                                    {booking.packagePrice > 0 && (
                                                                        <>
                                                                            <br />
                                                                            <small className="text-muted">
                                                                                {formatInr(booking.packagePrice)}
                                                                            </small>
                                                                        </>
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <span className="text-muted">No Package</span>
                                                            )}
                                                        </td>

                                                        <td style={{ minWidth: "185px" }}>
                                                            {(() => {
                                                                const totalAmt =
                                                                    Math.max(
                                                                        0,
                                                                        Number(booking.totalAmount) > 0
                                                                            ? Number(booking.totalAmount)
                                                                            : Number(booking.packagePrice || 0)
                                                                    ) || 0;
                                                                const paidAmt = Math.max(0, Number(booking.paidAmount || 0) || 0);
                                                                const remainingAmt = Math.max(
                                                                    0,
                                                                    Number(booking.remainingAmount ?? totalAmt - paidAmt) || 0
                                                                );
                                                                const pBadge = getPaymentBadgeMeta(
                                                                    booking.paymentStatus,
                                                                    paidAmt,
                                                                    remainingAmt
                                                                );
                                                                const rowTxs = paymentsByBooking[booking._id] || [];
                                                                const selectedAmt =
                                                                    booking.requestedAmount ||
                                                                    rowTxs[0]?.amount ||
                                                                    0;

                                                                return (
                                                                    <div>
                                                                        <span className={`badge ${pBadge.className} mb-1`}>
                                                                            {pBadge.label}
                                                                        </span>
                                                                        {totalAmt > 0 && (
                                                                            <div className="small text-muted">
                                                                                Paid: <strong className="text-dark">{formatInr(paidAmt)}</strong> /{" "}
                                                                                {formatInr(totalAmt)}
                                                                            </div>
                                                                        )}
                                                                        {selectedAmt > 0 && selectedAmt !== paidAmt && (
                                                                            <div className="small text-muted">
                                                                                Selected: {formatInr(selectedAmt)}
                                                                            </div>
                                                                        )}
                                                                        {remainingAmt > 0 && (
                                                                            <div className="small text-danger">
                                                                                Due: {formatInr(remainingAmt)}
                                                                            </div>
                                                                        )}
                                                                        {booking.razorpayPaymentId && (
                                                                            <div
                                                                                className="text-muted text-truncate"
                                                                                style={{ maxWidth: "170px", fontSize: "0.72rem" }}
                                                                                title={booking.razorpayPaymentId}
                                                                            >
                                                                                {booking.razorpayPaymentId}
                                                                            </div>
                                                                        )}
                                                                        {rowTxs.length > 0 && (
                                                                            <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                                                {rowTxs.length}{" "}
                                                                                {rowTxs.length === 1 ? "attempt" : "attempts"}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>

                                                        <td>
                                                            <div className="fw-semibold mb-1">
                                                                {formatDate(booking.eventDate)}
                                                            </div>
                                                            {renderTimeBadge(booking)}
                                                        </td>

                                                        <td>
                                                            <span
                                                                className={`badge ${
                                                                    getBookingBadgeMeta(status).className
                                                                }`}
                                                            >
                                                                {getBookingBadgeMeta(status).label}
                                                            </span>
                                                        </td>

                                                        <td style={{ minWidth: "240px" }}>
                                                            <div className="d-flex flex-wrap gap-1 mb-2">
                                                                {actions.canConfirm && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-success btn-sm"
                                                                        disabled={isRowBusy}
                                                                        title={
                                                                            !timesComplete
                                                                                ? "Assign start & end times before confirming"
                                                                                : "Confirm booking"
                                                                        }
                                                                        onClick={() =>
                                                                            updateStatus(booking, "Confirmed")
                                                                        }
                                                                    >
                                                                        Confirm
                                                                    </button>
                                                                )}

                                                                {actions.canCancel && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-warning text-dark btn-sm"
                                                                        disabled={isRowBusy}
                                                                        onClick={() =>
                                                                            openCancelModal(booking)
                                                                        }
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                )}

                                                                {actions.canReschedule && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-dark btn-sm"
                                                                        disabled={isRowBusy}
                                                                        onClick={() =>
                                                                            openRescheduleModal(booking)
                                                                        }
                                                                    >
                                                                        {!timesComplete
                                                                            ? "Set Times"
                                                                            : "Reschedule"}
                                                                    </button>
                                                                )}

                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-secondary btn-sm"
                                                                    onClick={() =>
                                                                        openDetailModal(booking)
                                                                    }
                                                                >
                                                                    Details
                                                                </button>

                                                                {(status === "Cancelled" ||
                                                                    status === "Completed") && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        disabled={isRowBusy}
                                                                        onClick={() =>
                                                                            openDeleteModal(booking)
                                                                        }
                                                                    >
                                                                        Delete
                                                                    </button>
                                                                )}
                                                            </div>

                                                            <div className="d-flex gap-1 align-items-center">
                                                                <select
                                                                    className="form-select form-select-sm"
                                                                    aria-label={`Status for ${booking.name}`}
                                                                    value={status}
                                                                    disabled={
                                                                        isRowBusy ||
                                                                        !actions.canChangeStatusDropdown
                                                                    }
                                                                    onChange={(e) =>
                                                                        updateStatus(
                                                                            booking,
                                                                            e.target.value
                                                                        )
                                                                    }
                                                                >
                                                                    {actions.canChangeStatusDropdown ? (
                                                                        BOOKING_STATUSES.map((st) => (
                                                                            <option key={st} value={st}>
                                                                                {st}
                                                                            </option>
                                                                        ))
                                                                    ) : (
                                                                        <option value={status}>
                                                                            {status}
                                                                        </option>
                                                                    )}
                                                                </select>

                                                                {status !== "Cancelled" &&
                                                                    status !== "Completed" && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-danger btn-sm"
                                                                            aria-label={`Delete booking for ${booking.name}`}
                                                                            disabled={isRowBusy}
                                                                            onClick={() =>
                                                                                openDeleteModal(booking)
                                                                            }
                                                                        >
                                                                            <i
                                                                                className="bi bi-trash"
                                                                                aria-hidden="true"
                                                                            ></i>
                                                                        </button>
                                                                    )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* MOBILE CARD LAYOUT */}
                            <div className="d-md-none">
                                <div className="d-flex flex-column gap-3">
                                    {filteredBookings.map((booking, index) => {
                                        const isRowBusy = busyId === booking._id;
                                        const status = normalizeBookingStatus(booking.status);
                                        const actions = getEligibleActions(status);
                                        const timesComplete = hasCompleteEventTimes(booking);

                                        return (
                                            <div
                                                key={booking._id}
                                                className="border rounded-3 p-3 shadow-sm"
                                            >
                                                <div className="d-flex justify-content-between align-items-start gap-2 mb-3">
                                                    <div>
                                                        <div
                                                            className="fw-bold"
                                                            style={{ overflowWrap: "anywhere" }}
                                                        >
                                                            #{index + 1} · {booking.name}
                                                        </div>
                                                        <small
                                                            className="text-muted d-block"
                                                            style={{ overflowWrap: "anywhere" }}
                                                        >
                                                            {booking.email} • {booking.phone || "No phone"}
                                                        </small>
                                                    </div>

                                                    <span
                                                        className={`badge ${
                                                            STATUS_BADGE[status] ||
                                                            "bg-secondary"
                                                        }`}
                                                    >
                                                        {status}
                                                    </span>
                                                </div>

                                                <div className="row g-2 small mb-3">
                                                    <div className="col-6">
                                                        <span className="text-muted d-block">Event</span>
                                                        <strong>{booking.eventType}</strong>
                                                    </div>
                                                    <div className="col-6">
                                                        <span className="text-muted d-block">Date</span>
                                                        <strong>{formatDate(booking.eventDate)}</strong>
                                                    </div>
                                                    <div className="col-12">
                                                        <span className="text-muted d-block">Time Window</span>
                                                        {renderTimeBadge(booking)}
                                                    </div>
                                                    <div className="col-12">
                                                        <span className="text-muted d-block">Package</span>
                                                        {booking.packageName ? (
                                                            <span>
                                                                <strong>{booking.packageName}</strong>
                                                                {booking.packagePrice > 0
                                                                    ? ` (₹${Number(
                                                                          booking.packagePrice
                                                                      ).toLocaleString("en-IN")})`
                                                                    : ""}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted">No Package</span>
                                                        )}
                                                    </div>
                                                    <div className="col-12">
                                                        <span className="text-muted d-block">Location</span>
                                                        <span>{booking.location || "-"}</span>
                                                    </div>
                                                    {(() => {
                                                        const totalAmt =
                                                            Math.max(
                                                                0,
                                                                Number(booking.totalAmount) > 0
                                                                    ? Number(booking.totalAmount)
                                                                    : Number(booking.packagePrice || 0)
                                                            ) || 0;
                                                        const paidAmt = Math.max(0, Number(booking.paidAmount || 0) || 0);
                                                        const remainingAmt = Math.max(
                                                            0,
                                                            Number(booking.remainingAmount ?? totalAmt - paidAmt) || 0
                                                        );
                                                        const pBadge = getPaymentBadgeMeta(booking.paymentStatus);
                                                        return (
                                                            <div className="col-12">
                                                                <span className="text-muted d-block">Payment</span>
                                                                <div className="d-flex flex-wrap align-items-center gap-2 mt-1">
                                                                    <span className={`badge ${pBadge.className}`}>
                                                                        {pBadge.label}
                                                                    </span>
                                                                    {totalAmt > 0 && (
                                                                        <span>
                                                                            Paid {formatInr(paidAmt)} / {formatInr(totalAmt)}
                                                                            {remainingAmt > 0 && ` (Due ${formatInr(remainingAmt)})`}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {booking.razorpayPaymentId && (
                                                                    <div className="text-muted mt-1" style={{ fontSize: "0.75rem" }}>
                                                                        Razorpay ID: <code>{booking.razorpayPaymentId}</code>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>

                                                <div className="pt-2 border-top d-flex flex-column gap-2">
                                                    <div className="d-flex flex-wrap gap-2">
                                                        {actions.canConfirm && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-success btn-sm flex-fill"
                                                                disabled={isRowBusy}
                                                                onClick={() =>
                                                                    updateStatus(booking, "Confirmed")
                                                                }
                                                            >
                                                                Confirm
                                                            </button>
                                                        )}

                                                        {actions.canCancel && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-warning text-dark btn-sm flex-fill"
                                                                disabled={isRowBusy}
                                                                onClick={() => openCancelModal(booking)}
                                                            >
                                                                Cancel
                                                            </button>
                                                        )}

                                                        {actions.canReschedule && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-dark btn-sm flex-fill"
                                                                disabled={isRowBusy}
                                                                onClick={() => openRescheduleModal(booking)}
                                                            >
                                                                {!timesComplete
                                                                    ? "Set Times"
                                                                    : "Reschedule"}
                                                            </button>
                                                        )}

                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm flex-fill"
                                                            onClick={() => openDetailModal(booking)}
                                                        >
                                                            Details
                                                        </button>

                                                        {(status === "Cancelled" ||
                                                            status === "Completed") && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm flex-fill"
                                                                disabled={isRowBusy}
                                                                onClick={() => openDeleteModal(booking)}
                                                            >
                                                                Delete
                                                            </button>
                                                        )}
                                                    </div>

                                                    {actions.canChangeStatusDropdown && (
                                                        <div className="d-flex gap-2">
                                                            <select
                                                                className="form-select form-select-sm"
                                                                aria-label={`Change status for ${booking.name}`}
                                                                value={status}
                                                                disabled={isRowBusy}
                                                                onChange={(e) =>
                                                                    updateStatus(booking, e.target.value)
                                                                }
                                                            >
                                                                {BOOKING_STATUSES.map((st) => (
                                                                    <option key={st} value={st}>
                                                                        {st}
                                                                    </option>
                                                                ))}
                                                            </select>

                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm"
                                                                disabled={isRowBusy}
                                                                onClick={() => openDeleteModal(booking)}
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* ================= COMPLETE BOOKING DETAILS DIALOG ================= */}
            <dialog
                ref={detailDialogRef}
                closedby="any"
                className="admin-booking-dialog"
                aria-labelledby="booking-detail-modal-title"
                onClose={() => setActiveDetailBooking(null)}
            >
                {activeDetailBooking && (() => {
                    const detailStatus = normalizeBookingStatus(activeDetailBooking.status);
                    const detailActions = getEligibleActions(detailStatus);
                    const detailHasTimes = hasCompleteEventTimes(activeDetailBooking);
                    return (
                        <div className="p-4">
                            <div className="d-flex justify-content-between align-items-start mb-3 pb-2 border-bottom">
                                <div>
                                    <span
                                        className={`badge ${
                                            STATUS_BADGE[detailStatus] || "bg-secondary"
                                        } mb-2`}
                                    >
                                        {detailStatus}
                                    </span>
                                    <h2 id="booking-detail-modal-title" className="h5 fw-bold mb-0">
                                        Booking Details — {activeDetailBooking.name}
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    className="btn-close"
                                    aria-label="Close booking details"
                                    onClick={closeDetailModal}
                                    autoFocus
                                ></button>
                            </div>

                            <div className="row g-3 small mb-4">
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Customer Name</span>
                                    <strong>{activeDetailBooking.name}</strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Phone</span>
                                    <strong>{activeDetailBooking.phone || "-"}</strong>
                                </div>
                                <div className="col-12">
                                    <span className="text-muted d-block">Email</span>
                                    <strong style={{ overflowWrap: "anywhere" }}>
                                        {activeDetailBooking.email}
                                    </strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Event Type</span>
                                    <strong>{activeDetailBooking.eventType}</strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Location</span>
                                    <strong>{activeDetailBooking.location || "-"}</strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Event Date</span>
                                    <strong>{formatDate(activeDetailBooking.eventDate)}</strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Time Window</span>
                                    {renderTimeBadge(activeDetailBooking)}
                                </div>
                                <div className="col-12">
                                    <span className="text-muted d-block">Booking ID</span>
                                    <code>{activeDetailBooking._id}</code>
                                </div>
                                <div className="col-12">
                                    <span className="text-muted d-block">Selected Package</span>
                                    {activeDetailBooking.packageName ? (
                                        <strong>
                                            {activeDetailBooking.packageName}
                                            {activeDetailBooking.packagePrice > 0
                                                ? ` — ₹${Number(
                                                      activeDetailBooking.packagePrice
                                                  ).toLocaleString("en-IN")}`
                                                : ""}
                                        </strong>
                                    ) : (
                                        <span className="text-muted">No Package Selected</span>
                                    )}
                                </div>
                                {(() => {
                                    const totalAmt =
                                        Math.max(
                                            0,
                                            Number(activeDetailBooking.totalAmount) > 0
                                                ? Number(activeDetailBooking.totalAmount)
                                                : Number(activeDetailBooking.packagePrice || 0)
                                        ) || 0;
                                    const paidAmt = Math.max(
                                        0,
                                        Number(activeDetailBooking.paidAmount || 0) || 0
                                    );
                                    const remainingAmt = Math.max(
                                        0,
                                        Number(
                                            activeDetailBooking.remainingAmount ?? totalAmt - paidAmt
                                        ) || 0
                                    );
                                    const pBadge = getPaymentBadgeMeta(
                                        activeDetailBooking.paymentStatus,
                                        paidAmt,
                                        remainingAmt
                                    );
                                    const selectedAmt =
                                        activeDetailBooking.requestedAmount ||
                                        detailPayments[0]?.amount ||
                                        0;

                                    return (
                                        <div className="col-12">
                                            <div className="bg-light border rounded p-3">
                                                <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1">
                                                    <span className="fw-semibold">Razorpay Payment Details</span>
                                                    <div className="d-flex gap-1">
                                                        <span className={`badge ${getBookingBadgeMeta(detailStatus).className}`}>
                                                            {getBookingBadgeMeta(detailStatus).label}
                                                        </span>
                                                        <span className={`badge ${pBadge.className}`}>
                                                            {pBadge.label}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="row g-2 small">
                                                    <div className="col-sm-3">
                                                        <span className="text-muted d-block">Total Package</span>
                                                        <strong>{formatInr(totalAmt)}</strong>
                                                    </div>
                                                    <div className="col-sm-3">
                                                        <span className="text-muted d-block">Selected Amount</span>
                                                        <strong>{selectedAmt > 0 ? formatInr(selectedAmt) : "-"}</strong>
                                                    </div>
                                                    <div className="col-sm-3">
                                                        <span className="text-muted d-block">Total Paid</span>
                                                        <strong className="text-success">
                                                            {formatInr(paidAmt)}
                                                        </strong>
                                                    </div>
                                                    <div className="col-sm-3">
                                                        <span className="text-muted d-block">Remaining Balance</span>
                                                        <strong className={remainingAmt > 0 ? "text-danger" : ""}>
                                                            {formatInr(remainingAmt)}
                                                        </strong>
                                                    </div>
                                                    <div className="col-sm-6">
                                                        <span className="text-muted d-block">Payment Type</span>
                                                        <strong>{activeDetailBooking.paymentType || "Not Paid Yet"}</strong>
                                                    </div>
                                                    <div className="col-sm-6">
                                                        <span className="text-muted d-block">Payment Date</span>
                                                        <strong>
                                                            {activeDetailBooking.paymentDate
                                                                ? new Date(
                                                                      activeDetailBooking.paymentDate
                                                                  ).toLocaleString("en-IN")
                                                                : "-"}
                                                        </strong>
                                                    </div>
                                                    <div className="col-12">
                                                        <span className="text-muted d-block">Razorpay Payment ID</span>
                                                        <code>
                                                            {activeDetailBooking.razorpayPaymentId || "Not paid yet"}
                                                        </code>
                                                    </div>
                                                </div>

                                                {detailPaymentsLoading ? (
                                                    <div className="small text-muted mt-2">
                                                        Loading transaction history...
                                                    </div>
                                                ) : (
                                                    detailPayments.length > 0 && (
                                                        <div className="mt-2 pt-2 border-top">
                                                            <span className="small fw-semibold d-block mb-1">
                                                                Transactions ({detailPayments.length})
                                                            </span>
                                                            {detailPayments.map((tx) => (
                                                                <div
                                                                    key={tx._id}
                                                                    className="d-flex justify-content-between align-items-center small py-1 border-bottom"
                                                                >
                                                                    <span>
                                                                        {tx.paymentType} ({tx.status}){" "}
                                                                        {tx.razorpayPaymentId && (
                                                                            <code>{tx.razorpayPaymentId}</code>
                                                                        )}
                                                                    </span>
                                                                    <strong>{formatInr(tx.amount)}</strong>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}
                                <div className="col-12">
                                    <span className="text-muted d-block">Customer Message</span>
                                    <div className="bg-light border rounded p-2 mt-1">
                                        {activeDetailBooking.message || "No additional notes."}
                                    </div>
                                </div>
                                {activeDetailBooking.createdAt && (
                                    <div className="col-12 text-muted">
                                        Submitted:{" "}
                                        {new Date(activeDetailBooking.createdAt).toLocaleString("en-IN")}
                                    </div>
                                )}
                            </div>

                            {!detailHasTimes && detailActions.canConfirm && (
                                <div className="alert alert-warning py-2 small mb-3" role="note">
                                    <i className="bi bi-info-circle-fill me-2" aria-hidden="true"></i>
                                    Legacy booking missing time window. Assign starting and ending times before confirming.
                                </div>
                            )}

                            <div className="d-flex flex-wrap justify-content-end gap-2 pt-3 border-top">
                                {detailActions.canConfirm && (
                                    <button
                                        type="button"
                                        className="btn btn-success btn-sm"
                                        onClick={async () => {
                                            const ok = await updateStatus(
                                                activeDetailBooking,
                                                "Confirmed"
                                            );
                                            if (ok) closeDetailModal();
                                        }}
                                    >
                                        Confirm Booking
                                    </button>
                                )}
                                {detailActions.canCancel && (
                                    <button
                                        type="button"
                                        className="btn btn-outline-warning text-dark btn-sm"
                                        onClick={() => {
                                            const target = activeDetailBooking;
                                            closeDetailModal();
                                            openCancelModal(target);
                                        }}
                                    >
                                        Cancel Booking
                                    </button>
                                )}
                                {detailActions.canReschedule && (
                                    <button
                                        type="button"
                                        className="btn btn-outline-dark btn-sm"
                                        onClick={() => {
                                            const target = activeDetailBooking;
                                            closeDetailModal();
                                            openRescheduleModal(target);
                                        }}
                                    >
                                        {!detailHasTimes ? "Assign Times" : "Reschedule"}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={closeDetailModal}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    );
                })()}
            </dialog>

            {/* ================= RESCHEDULE BOOKING DIALOG ================= */}
            <dialog
                ref={rescheduleDialogRef}
                closedby="any"
                className="admin-booking-dialog"
                aria-labelledby="reschedule-modal-title"
                onClose={() => setRescheduleBooking(null)}
            >
                {rescheduleBooking && (
                    <form onSubmit={handleSaveReschedule} className="p-4">
                        <div className="d-flex justify-content-between align-items-start mb-3 pb-2 border-bottom">
                            <div>
                                <h2 id="reschedule-modal-title" className="h5 fw-bold mb-1">
                                    Reschedule Booking
                                </h2>
                                <small className="text-muted">
                                    {rescheduleBooking.name} — {rescheduleBooking.eventType}
                                </small>
                            </div>
                            <button
                                type="button"
                                className="btn-close"
                                aria-label="Close reschedule modal"
                                onClick={closeRescheduleModal}
                            ></button>
                        </div>

                        {rescheduleError && (
                            <div className="alert alert-danger py-2 small" role="alert">
                                <i className="bi bi-exclamation-triangle-fill me-2" aria-hidden="true"></i>
                                {rescheduleError}
                            </div>
                        )}

                        <div className="mb-3">
                            <label htmlFor="reschedule-date" className="form-label fw-semibold small">
                                Event Date
                            </label>
                            <input
                                id="reschedule-date"
                                type="date"
                                className="form-control"
                                value={rescheduleForm.eventDate}
                                onChange={(e) =>
                                    setRescheduleForm((p) => ({ ...p, eventDate: e.target.value }))
                                }
                                required
                                autoFocus
                            />
                        </div>

                        <div className="row g-3 mb-4">
                            <div className="col-sm-6">
                                <label htmlFor="reschedule-start" className="form-label fw-semibold small">
                                    Starting Time
                                </label>
                                <input
                                    id="reschedule-start"
                                    type="text"
                                    className="form-control"
                                    placeholder="09:00 AM"
                                    value={rescheduleForm.eventTime}
                                    onChange={(e) =>
                                        setRescheduleForm((p) => ({
                                            ...p,
                                            eventTime: e.target.value,
                                        }))
                                    }
                                    required
                                />
                            </div>
                            <div className="col-sm-6">
                                <label htmlFor="reschedule-end" className="form-label fw-semibold small">
                                    Ending Time
                                </label>
                                <input
                                    id="reschedule-end"
                                    type="text"
                                    className="form-control"
                                    placeholder="01:00 PM"
                                    value={rescheduleForm.eventEndTime}
                                    onChange={(e) =>
                                        setRescheduleForm((p) => ({
                                            ...p,
                                            eventEndTime: e.target.value,
                                        }))
                                    }
                                    required
                                />
                            </div>
                        </div>

                        <div className="d-flex flex-wrap justify-content-end gap-2 pt-2 border-top">
                            <button
                                type="button"
                                className="btn btn-outline-secondary"
                                onClick={closeRescheduleModal}
                                disabled={rescheduleSaving}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="btn btn-dark"
                                disabled={rescheduleSaving}
                            >
                                {rescheduleSaving ? "Checking & Saving..." : "Save New Schedule"}
                            </button>
                        </div>
                    </form>
                )}
            </dialog>

            {/* ================= CANCEL BOOKING DIALOG ================= */}
            <dialog
                ref={cancelDialogRef}
                closedby="any"
                className="admin-booking-dialog"
                aria-labelledby="cancel-booking-modal-title"
                onClose={() => setCancelTarget(null)}
            >
                {cancelTarget && (
                    <form onSubmit={handleConfirmCancel} className="p-4">
                        <div className="d-flex justify-content-between align-items-start mb-3 pb-2 border-bottom">
                            <div>
                                <h2 id="cancel-booking-modal-title" className="h5 fw-bold mb-1">
                                    Cancel Booking Request
                                </h2>
                                <small className="text-muted">
                                    {cancelTarget.name} — {formatDate(cancelTarget.eventDate)}
                                </small>
                            </div>
                            <button
                                type="button"
                                className="btn-close"
                                aria-label="Close cancel booking dialog"
                                onClick={closeCancelModal}
                            ></button>
                        </div>

                        <div className="mb-3">
                            <label htmlFor="cancel-reason-input" className="form-label fw-semibold small">
                                Cancellation Reason for Customer Email (Optional)
                            </label>
                            <textarea
                                id="cancel-reason-input"
                                rows="3"
                                className="form-control"
                                placeholder="e.g. Studio schedule conflict or unavailable crew..."
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                maxLength={300}
                                autoFocus
                            ></textarea>
                        </div>

                        <div className="d-flex flex-wrap justify-content-end gap-2 pt-2 border-top">
                            <button
                                type="button"
                                className="btn btn-outline-secondary"
                                onClick={closeCancelModal}
                                disabled={cancelSaving}
                            >
                                Keep Booking
                            </button>
                            <button
                                type="submit"
                                className="btn btn-danger"
                                disabled={cancelSaving}
                            >
                                {cancelSaving ? "Cancelling..." : "Confirm Cancellation"}
                            </button>
                        </div>
                    </form>
                )}
            </dialog>

            {/* ================= DELETE CONFIRMATION DIALOG ================= */}
            <dialog
                ref={deleteDialogRef}
                closedby="any"
                className="admin-booking-dialog"
                aria-labelledby="delete-booking-title"
                onClose={() => setDeleteTarget(null)}
            >
                {deleteTarget && (
                    <div className="p-4">
                        <h2 id="delete-booking-title" className="h5 fw-bold mb-2">
                            Delete Booking Record?
                        </h2>
                        <p className="text-muted small mb-4">
                            Permanently delete the booking for{" "}
                            <strong>{deleteTarget.name}</strong> ({deleteTarget.eventType} on{" "}
                            {formatDate(deleteTarget.eventDate)})? This action cannot be undone.
                        </p>
                        <div className="d-flex flex-wrap justify-content-end gap-2">
                            <button
                                type="button"
                                className="btn btn-outline-secondary"
                                onClick={closeDeleteModal}
                                disabled={deleteSaving}
                                autoFocus
                            >
                                Keep Record
                            </button>
                            <button
                                type="button"
                                className="btn btn-danger"
                                onClick={handleConfirmDelete}
                                disabled={deleteSaving}
                            >
                                {deleteSaving ? "Deleting..." : "Delete Booking"}
                            </button>
                        </div>
                    </div>
                )}
            </dialog>
        </div>
    );
}

export default Bookings;
