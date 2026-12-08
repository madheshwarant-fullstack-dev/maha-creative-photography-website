import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
    API_URL,
    createPaymentOrderApi,
    verifyPaymentApi,
    markPaymentFailedApi,
    fetchMyPaymentsApi,
    fetchMyInvoicesApi,
    downloadInvoicePdfApi,
    fetchMyNotificationsApi,
    isJwtExpired,
} from "../../services/api";
import MyReviewsSection from "../../components/MyReviewsSection";
import {
    openRazorpayCheckout,
    formatInr,
    MIN_CUSTOM_PAYMENT_INR,
    validateCustomPaymentAmount,
    normalizePaymentStatusKey,
    getPaymentBadgeMeta,
    getBookingBadgeMeta,
} from "../../utils/razorpay";

function MyBookings() {
    const navigate = useNavigate();

    const [bookings, setBookings] = useState([]);
    const [paymentsByBooking, setPaymentsByBooking] = useState({});
    const [myInvoices, setMyInvoices] = useState([]);
    const [notifications, setNotifications] = useState({
        reminders: [],
        whatsappLogs: [],
        emailLogs: [],
    });
    const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reviewTargetBookingId, setReviewTargetBookingId] = useState(null);
    const [payingBookingId, setPayingBookingId] = useState(null);
    const [customOpenMap, setCustomOpenMap] = useState({});
    const [customAmountMap, setCustomAmountMap] = useState({});
    const [customErrorMap, setCustomErrorMap] = useState({});
    const [paymentNotice, setPaymentNotice] = useState({ type: "", text: "" });

    const fetchMyBookings = useCallback(async () => {
        try {
            setLoading(true);
            setError("");

            const token = localStorage.getItem("token");

            if (!token || isJwtExpired(token)) {
                localStorage.removeItem("token");
                localStorage.removeItem("user");
                navigate("/login");
                return;
            }

            const [bookingsResponse, myPaymentsData, myInvoicesData, myNotifData] =
                await Promise.all([
                    fetch(`${API_URL}/api/bookings/my-bookings`, {
                        headers: {
                            Authorization: `Bearer ${token}`,
                        },
                    }),
                    fetchMyPaymentsApi().catch(() => ({ success: false, payments: [] })),
                    fetchMyInvoicesApi().catch(() => ({ success: false, invoices: [] })),
                    fetchMyNotificationsApi().catch(() => ({
                        success: false,
                        reminders: [],
                        whatsappLogs: [],
                        emailLogs: [],
                    })),
                ]);

            const data = await bookingsResponse.json();

            if (!bookingsResponse.ok) {
                if (bookingsResponse.status === 401) {
                    localStorage.removeItem("token");
                    localStorage.removeItem("user");
                    navigate("/login");
                    return;
                }

                throw new Error(data.message || "Failed to fetch bookings");
            }

            if (data.success) {
                setBookings(data.bookings || []);
            } else {
                setError(data.message || "Unable to load bookings");
            }

            const grouped = {};
            const txList = Array.isArray(myPaymentsData?.payments) ? myPaymentsData.payments : [];
            for (const tx of txList) {
                const bId = String(tx.bookingId?._id || tx.bookingId || "");
                if (!bId) continue;
                if (!grouped[bId]) grouped[bId] = [];
                grouped[bId].push(tx);
            }
            setPaymentsByBooking(grouped);
            setMyInvoices(Array.isArray(myInvoicesData?.invoices) ? myInvoicesData.invoices : []);
            setNotifications({
                reminders: Array.isArray(myNotifData?.reminders) ? myNotifData.reminders : [],
                whatsappLogs: Array.isArray(myNotifData?.whatsappLogs) ? myNotifData.whatsappLogs : [],
                emailLogs: Array.isArray(myNotifData?.emailLogs) ? myNotifData.emailLogs : [],
            });
        } catch (error) {
            console.error("My bookings fetch error:", error);
            setError("Unable to load your bookings");
        } finally {
            setLoading(false);
        }
    }, [navigate]);

    useEffect(() => {
        Promise.resolve().then(() => {
            fetchMyBookings();
        });
    }, [fetchMyBookings]);

    const handlePayBooking = async (booking, requestedPaymentType, customAmountValue = null) => {
        if (!booking?._id || payingBookingId) return;
        setPaymentNotice({ type: "", text: "" });

        const totalAmt = Math.max(0, Number(booking.totalAmount ?? booking.packagePrice ?? 0) || 0);
        const paidAmt = Math.max(0, Number(booking.paidAmount || 0) || 0);
        const remainingAmt = Math.max(0, Number(booking.remainingAmount ?? totalAmt - paidAmt) || 0);

        if (requestedPaymentType === "Custom") {
            const validation = validateCustomPaymentAmount(customAmountValue, remainingAmt);
            if (!validation.valid) {
                setCustomErrorMap((prev) => ({ ...prev, [booking._id]: validation.error }));
                return;
            }
            setCustomErrorMap((prev) => ({ ...prev, [booking._id]: "" }));
        }

        try {
            setPayingBookingId(booking._id);

            const orderData = await createPaymentOrderApi({
                bookingId: booking._id,
                paymentType: requestedPaymentType,
                customAmount: requestedPaymentType === "Custom" ? Number(customAmountValue) : null,
            });

            if (!orderData?.success || !orderData.order?.id) {
                throw new Error(orderData?.message || "Unable to initiate Razorpay payment.");
            }

            await openRazorpayCheckout({
                orderData,
                description: `${booking.packageName || booking.eventType} (${orderData.paymentType} Payment)`,
                onSuccess: async (rzpResponse) => {
                    try {
                        const verifyRes = await verifyPaymentApi({
                            bookingId: booking._id,
                            razorpay_order_id: rzpResponse.razorpay_order_id,
                            razorpay_payment_id: rzpResponse.razorpay_payment_id,
                            razorpay_signature: rzpResponse.razorpay_signature,
                        });

                        setPaymentNotice({
                            type: "success",
                            text:
                                verifyRes?.message ||
                                "Payment verified and booking confirmed! Your dashboard has been updated.",
                        });
                        setCustomOpenMap((prev) => ({ ...prev, [booking._id]: false }));
                        setCustomAmountMap((prev) => ({ ...prev, [booking._id]: "" }));
                        await fetchMyBookings();
                    } catch (verifyErr) {
                        setPaymentNotice({
                            type: "danger",
                            text:
                                verifyErr.response?.data?.message ||
                                verifyErr.message ||
                                "Payment verification failed.",
                        });
                    } finally {
                        setPayingBookingId(null);
                    }
                },
                onFailure: async (failEvent) => {
                    const reason =
                        failEvent?.error?.description ||
                        failEvent?.error?.reason ||
                        "Payment failed during Razorpay checkout.";
                    await markPaymentFailedApi({
                        bookingId: booking._id,
                        razorpay_order_id: orderData.order.id,
                        reason,
                        cancelled: false,
                    }).catch(() => {});

                    setPaymentNotice({
                        type: "danger",
                        text: `Payment failed (${reason}). Please retry when ready.`,
                    });
                    await fetchMyBookings();
                    setPayingBookingId(null);
                },
                onDismiss: async () => {
                    await markPaymentFailedApi({
                        bookingId: booking._id,
                        razorpay_order_id: orderData.order.id,
                        reason: "Payment cancelled by customer at checkout.",
                        cancelled: true,
                    }).catch(() => {});

                    setPaymentNotice({
                        type: "warning",
                        text: "Payment was cancelled. Your booking is saved and payment is still pending.",
                    });
                    await fetchMyBookings();
                    setPayingBookingId(null);
                },
            });
        } catch (err) {
            if (err.response?.status === 401) {
                localStorage.removeItem("token");
                localStorage.removeItem("user");
                navigate("/login");
                return;
            }
            setPaymentNotice({
                type: "danger",
                text:
                    err.response?.data?.message ||
                    err.message ||
                    "Could not start Razorpay checkout.",
            });
            setPayingBookingId(null);
        }
    };

    // ================= STATUS DETAILS =================

    const getStatusDetails = (status) => {
        switch (status) {
            case "Confirmed":
                return {
                    icon: "✓",
                    className: "bg-success",
                    textClass: "text-success",
                };

            case "Completed":
                return {
                    icon: "✓",
                    className: "bg-primary",
                    textClass: "text-primary",
                };

            case "Cancelled":
                return {
                    icon: "✕",
                    className: "bg-danger",
                    textClass: "text-danger",
                };

            default:
                return {
                    icon: (
                        <i className="bi bi-hourglass-split"></i>
                    ),
                    className: "bg-warning text-dark",
                    textClass: "text-warning",
                };
        }
    };

    // ================= STATUS PROGRESS =================

    const getStatusStep = (status) => {
        switch (status) {
            case "Pending":
                return 1;

            case "Confirmed":
                return 2;

            case "Completed":
                return 3;

            case "Cancelled":
                return 0;

            default:
                return 1;
        }
    };

    // ================= DATE FORMAT =================

    const formatDate = (date) => {
        return new Date(date).toLocaleDateString(
            "en-IN",
            {
                day: "2-digit",
                month: "short",
                year: "numeric",
            }
        );
    };

    if (loading) {
        return (
            <section className="py-5">
                <div className="container text-center">
                    <div
                        className="spinner-border"
                        role="status"
                    >
                        <span className="visually-hidden">
                            Loading...
                        </span>
                    </div>

                    <p className="text-muted mt-3">
                        Loading your bookings...
                    </p>
                </div>
            </section>
        );
    }

    if (error) {
        return (
            <section className="py-5">
                <div className="container">
                    <div className="alert alert-danger text-center">
                        {error}
                    </div>

                    <div className="text-center">
                        <button
                            className="btn btn-dark"
                            onClick={fetchMyBookings}
                        >
                            Try Again
                        </button>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="py-5">
            <div className="container">

                {/* ================= HEADING ================= */}

                <div className="text-center mb-5">
                    <h2 className="fw-bold">
                        My Bookings
                    </h2>

                    <p className="text-muted">
                        View and track your photography bookings
                    </p>
                </div>

                {paymentNotice.text && (
                    <div
                        className={`alert alert-${
                            paymentNotice.type === "danger"
                                ? "danger"
                                : paymentNotice.type === "warning"
                                ? "warning"
                                : "success"
                        } d-flex justify-content-between align-items-center mb-4`}
                        role="status"
                    >
                        <span>{paymentNotice.text}</span>
                        <button
                            type="button"
                            className="btn-close"
                            aria-label="Close payment notification"
                            onClick={() => setPaymentNotice({ type: "", text: "" })}
                        ></button>
                    </div>
                )}

                {/* ================= NO BOOKINGS ================= */}

                {bookings.length === 0 ? (
                    <div className="text-center py-5">

                        <div className="mb-3">
                            <span
                                style={{
                                    fontSize: "60px",
                                }}
                            >
                                <i className="bi bi-camera-fill"></i>
                            </span>
                        </div>

                        <h4>No Bookings Yet</h4>

                        <p className="text-muted">
                            You haven't made any bookings yet.
                        </p>

                        <button
                            className="btn btn-dark"
                            onClick={() =>
                                navigate("/packages")
                            }
                        >
                            Explore Packages
                        </button>

                    </div>
                ) : (

                    /* ================= BOOKINGS ================= */

                    <div className="row g-4">

                        {bookings.map((booking) => {
                            const statusDetails =
                                getStatusDetails(
                                    booking.status
                                );

                            const currentStep =
                                getStatusStep(
                                    booking.status
                                );

                            return (
                                <div
                                    className="col-md-6 col-lg-4"
                                    key={booking._id}
                                >

                                    <div className="card h-100 border-0 shadow-sm">

                                        <div className="card-body p-4">

                                            {/* ================= TITLE ================= */}

                                            <div className="d-flex justify-content-between align-items-start gap-2 mb-3">

                                                <h5 className="card-title fw-bold mb-0">
                                                    {booking.packageName ||
                                                        "Photography Booking"}
                                                </h5>

                                                <div className="d-flex flex-column align-items-end gap-1">
                                                    <span
                                                        className={`badge ${
                                                            getBookingBadgeMeta(booking.status).className
                                                        }`}
                                                    >
                                                        {statusDetails.icon}{" "}
                                                        {getBookingBadgeMeta(booking.status).label}
                                                    </span>
                                                </div>

                                            </div>

                                            <hr />

                                            {/* ================= BOOKING DETAILS ================= */}

                                            <p className="mb-2">
                                                <strong>
                                                    Event:
                                                </strong>{" "}
                                                {booking.eventType}
                                            </p>

                                            <p className="mb-2">
                                                <strong>
                                                    Date:
                                                </strong>{" "}
                                                {formatDate(
                                                    booking.eventDate
                                                )}
                                            </p>

                                            <p className="mb-2">
                                                <strong>
                                                    Event Time:
                                                </strong>{" "}
                                                {booking.eventTime && booking.eventEndTime
                                                    ? `${booking.eventTime} – ${booking.eventEndTime}`
                                                    : booking.eventTime || "To be coordinated"}
                                            </p>

                                            <p className="mb-2">
                                                <strong>
                                                    Location:
                                                </strong>{" "}
                                                {booking.location}
                                            </p>

                                            {(() => {
                                                const totalAmt =
                                                    Math.max(
                                                        0,
                                                        Number(booking.totalAmount) > 0
                                                            ? Number(booking.totalAmount)
                                                            : Number(booking.packagePrice || 0)
                                                    ) || 0;
                                                const paidAmt = Math.max(0, Number(booking.paidAmount || 0) || 0);
                                                const remainingAmt =
                                                    booking.remainingAmount !== undefined &&
                                                    booking.remainingAmount !== null
                                                        ? Math.max(0, Number(booking.remainingAmount) || 0)
                                                        : Math.max(0, totalAmt - paidAmt);
                                                const normalizedPayStatus = normalizePaymentStatusKey(
                                                    booking.paymentStatus,
                                                    paidAmt,
                                                    remainingAmt
                                                );
                                                const payBadge = getPaymentBadgeMeta(
                                                    booking.paymentStatus,
                                                    paidAmt,
                                                    remainingAmt
                                                );
                                                const isPaying = payingBookingId === booking._id;
                                                const canPay =
                                                    totalAmt > 0 &&
                                                    remainingAmt > 0 &&
                                                    booking.status !== "Cancelled" &&
                                                    normalizedPayStatus !== "Refunded";
                                                const minAllowed =
                                                    remainingAmt > 0
                                                        ? Math.min(MIN_CUSTOM_PAYMENT_INR, remainingAmt)
                                                        : 0;
                                                const txHistory = paymentsByBooking[booking._id] || [];
                                                const isCustomOpen = Boolean(customOpenMap[booking._id]);
                                                const customInputVal = customAmountMap[booking._id] || "";
                                                const customErr = customErrorMap[booking._id] || "";

                                                if (totalAmt <= 0) return null;

                                                return (
                                                    <div className="p-3 bg-light rounded border mb-3">
                                                        <div className="d-flex justify-content-between align-items-center mb-2">
                                                            <small className="fw-bold text-uppercase text-muted">
                                                                Payment Status
                                                            </small>
                                                            <span className={`badge ${payBadge.className}`}>
                                                                {payBadge.label}
                                                            </span>
                                                        </div>
                                                        {booking.status === "Completed" &&
                                                            remainingAmt > 0 &&
                                                            normalizedPayStatus !== "Refunded" && (
                                                                <div className="alert alert-warning py-1 px-2 small mb-2">
                                                                    Session completed — online balance of{" "}
                                                                    <strong>{formatInr(remainingAmt)}</strong>{" "}
                                                                    is still pending.
                                                                </div>
                                                            )}
                                                        <div className="small d-flex justify-content-between mb-1">
                                                            <span className="text-muted">Total Package Price:</span>
                                                            <strong>{formatInr(totalAmt)}</strong>
                                                        </div>
                                                        <div className="small d-flex justify-content-between mb-1">
                                                            <span className="text-muted">Amount Paid:</span>
                                                            <strong className="text-success">{formatInr(paidAmt)}</strong>
                                                        </div>
                                                        <div className="small d-flex justify-content-between">
                                                            <span className="text-muted">Remaining Balance:</span>
                                                            <strong
                                                                className={
                                                                    remainingAmt > 0 ? "text-danger" : "text-success"
                                                                }
                                                            >
                                                                {formatInr(remainingAmt)}
                                                            </strong>
                                                        </div>

                                                        {booking.razorpayPaymentId && (
                                                            <div
                                                                className="text-muted mt-2 pt-2 border-top"
                                                                style={{ fontSize: "0.75rem" }}
                                                            >
                                                                Latest Payment ID:{" "}
                                                                <code>{booking.razorpayPaymentId}</code>
                                                                {booking.paymentDate && (
                                                                    <div className="mt-1">
                                                                        Verified:{" "}
                                                                        {new Date(booking.paymentDate).toLocaleString("en-IN")}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {txHistory.length > 0 && (
                                                            <details className="mt-2 pt-2 border-top small">
                                                                <summary className="text-muted fw-semibold" style={{ cursor: "pointer" }}>
                                                                    Payment History ({txHistory.length})
                                                                </summary>
                                                                <div className="mt-2 d-flex flex-column gap-1">
                                                                    {txHistory.map((tx) => (
                                                                        <div
                                                                            key={tx._id}
                                                                            className="bg-white border rounded p-2 d-flex justify-content-between align-items-center"
                                                                            style={{ fontSize: "0.75rem" }}
                                                                        >
                                                                            <div>
                                                                                <div className="fw-semibold">
                                                                                    {tx.paymentType} —{" "}
                                                                                    <span
                                                                                        className={
                                                                                            tx.status === "Paid"
                                                                                                ? "text-success"
                                                                                                : tx.status === "Failed"
                                                                                                ? "text-danger"
                                                                                                : "text-warning"
                                                                                        }
                                                                                    >
                                                                                        {tx.status === "Paid" ? "Verified Paid" : tx.status}
                                                                                    </span>
                                                                                </div>
                                                                                <div className="text-muted">
                                                                                    {tx.razorpayPaymentId || tx.razorpayOrderId}
                                                                                </div>
                                                                            </div>
                                                                            <strong>{formatInr(tx.amount)}</strong>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </details>
                                                        )}

                                                        {paidAmt > 0 && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-link btn-sm p-0 mt-2 text-decoration-none"
                                                                onClick={() => navigate(`/booking-success/${booking._id}`)}
                                                            >
                                                                View Confirmed Receipt →
                                                            </button>
                                                        )}

                                                        {canPay && (
                                                            <div className="d-flex flex-column gap-2 mt-3">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-dark btn-sm w-100"
                                                                    disabled={Boolean(payingBookingId)}
                                                                    onClick={() =>
                                                                        handlePayBooking(
                                                                            booking,
                                                                            normalizedPayStatus === "Partially Paid"
                                                                                ? "Balance"
                                                                                : "Full"
                                                                        )
                                                                    }
                                                                >
                                                                    {isPaying
                                                                        ? "Processing Payment..."
                                                                        : normalizedPayStatus === "Partially Paid"
                                                                        ? `Pay Remaining Balance (${formatInr(remainingAmt)})`
                                                                        : `Retry Payment (${formatInr(remainingAmt)} Full)`}
                                                                </button>

                                                                {!isCustomOpen ? (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-dark btn-sm w-100"
                                                                        disabled={Boolean(payingBookingId)}
                                                                        onClick={() => {
                                                                            setCustomOpenMap((prev) => ({
                                                                                ...prev,
                                                                                [booking._id]: true,
                                                                            }));
                                                                            setCustomErrorMap((prev) => ({
                                                                                ...prev,
                                                                                [booking._id]: "",
                                                                            }));
                                                                        }}
                                                                    >
                                                                        Enter Custom Payment Amount
                                                                    </button>
                                                                ) : (
                                                                    <div className="bg-white border rounded p-2 mt-1">
                                                                        <label
                                                                            htmlFor={`custom-amt-${booking._id}`}
                                                                            className="form-label small fw-semibold mb-1"
                                                                        >
                                                                            Enter Payment Amount
                                                                        </label>
                                                                        <div className="input-group input-group-sm mb-2">
                                                                            <span className="input-group-text">₹</span>
                                                                            <input
                                                                                id={`custom-amt-${booking._id}`}
                                                                                type="number"
                                                                                min={minAllowed}
                                                                                max={remainingAmt}
                                                                                step="1"
                                                                                className="form-control"
                                                                                placeholder={`₹${minAllowed} - ₹${remainingAmt}`}
                                                                                value={customInputVal}
                                                                                onChange={(e) => {
                                                                                    setCustomAmountMap((prev) => ({
                                                                                        ...prev,
                                                                                        [booking._id]: e.target.value,
                                                                                    }));
                                                                                    setCustomErrorMap((prev) => ({
                                                                                        ...prev,
                                                                                        [booking._id]: "",
                                                                                    }));
                                                                                }}
                                                                            />
                                                                        </div>
                                                                        {customErr && (
                                                                            <div className="text-danger small mb-2" role="alert">
                                                                                {customErr}
                                                                            </div>
                                                                        )}
                                                                        <div className="d-flex gap-2">
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-dark btn-sm flex-fill"
                                                                                disabled={Boolean(payingBookingId)}
                                                                                onClick={() =>
                                                                                    handlePayBooking(
                                                                                        booking,
                                                                                        "Custom",
                                                                                        customInputVal
                                                                                    )
                                                                                }
                                                                            >
                                                                                Pay Amount
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm"
                                                                                disabled={Boolean(payingBookingId)}
                                                                                onClick={() =>
                                                                                    setCustomOpenMap((prev) => ({
                                                                                        ...prev,
                                                                                        [booking._id]: false,
                                                                                    }))
                                                                                }
                                                                            >
                                                                                Cancel
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

                                            {booking.message && (
                                                <p className="mb-3">
                                                    <strong>
                                                        Message:
                                                    </strong>{" "}
                                                    {booking.message}
                                                </p>
                                            )}

                                            {/* ================= STATUS TRACKER ================= */}

                                            {booking.status !==
                                                "Cancelled" && (
                                                <div className="mt-4">

                                                    <small className="fw-semibold">
                                                        Booking Status
                                                    </small>

                                                    <div className="mt-3">

                                                        {/* Pending */}

                                                        <div className="d-flex align-items-center">

                                                            <div
                                                                className={`rounded-circle d-flex align-items-center justify-content-center ${
                                                                    currentStep >=
                                                                    1
                                                                        ? "bg-warning text-dark"
                                                                        : "bg-light text-muted"
                                                                }`}
                                                                style={{
                                                                    width: "32px",
                                                                    height: "32px",
                                                                    minWidth: "32px",
                                                                }}
                                                            >
                                                                1
                                                            </div>

                                                            <span
                                                                className={`ms-2 small ${
                                                                    currentStep >=
                                                                    1
                                                                        ? "fw-semibold"
                                                                        : "text-muted"
                                                                }`}
                                                            >
                                                                Pending
                                                            </span>

                                                        </div>

                                                        {/* Connector */}

                                                        <div
                                                            style={{
                                                                width: "2px",
                                                                height: "20px",
                                                                marginLeft:
                                                                    "15px",
                                                                background:
                                                                    currentStep >=
                                                                    2
                                                                        ? "#198754"
                                                                        : "#dee2e6",
                                                            }}
                                                        />

                                                        {/* Confirmed */}

                                                        <div className="d-flex align-items-center">

                                                            <div
                                                                className={`rounded-circle d-flex align-items-center justify-content-center ${
                                                                    currentStep >=
                                                                    2
                                                                        ? "bg-success text-white"
                                                                        : "bg-light text-muted"
                                                                }`}
                                                                style={{
                                                                    width: "32px",
                                                                    height: "32px",
                                                                    minWidth: "32px",
                                                                }}
                                                            >
                                                                2
                                                            </div>

                                                            <span
                                                                className={`ms-2 small ${
                                                                    currentStep >=
                                                                    2
                                                                        ? "fw-semibold"
                                                                        : "text-muted"
                                                                }`}
                                                            >
                                                                Confirmed
                                                            </span>

                                                        </div>

                                                        {/* Connector */}

                                                        <div
                                                            style={{
                                                                width: "2px",
                                                                height: "20px",
                                                                marginLeft:
                                                                    "15px",
                                                                background:
                                                                    currentStep >=
                                                                    3
                                                                        ? "#0d6efd"
                                                                        : "#dee2e6",
                                                            }}
                                                        />

                                                        {/* Completed */}

                                                        <div className="d-flex align-items-center">

                                                            <div
                                                                className={`rounded-circle d-flex align-items-center justify-content-center ${
                                                                    currentStep >=
                                                                    3
                                                                        ? "bg-primary text-white"
                                                                        : "bg-light text-muted"
                                                                }`}
                                                                style={{
                                                                    width: "32px",
                                                                    height: "32px",
                                                                    minWidth: "32px",
                                                                }}
                                                            >
                                                                3
                                                            </div>

                                                            <span
                                                                className={`ms-2 small ${
                                                                    currentStep >=
                                                                    3
                                                                        ? "fw-semibold"
                                                                        : "text-muted"
                                                                }`}
                                                            >
                                                                Completed
                                                            </span>

                                                        </div>

                                                    </div>

                                                </div>
                                            )}

                                            {/* ================= CANCELLED ================= */}

                                            {booking.status ===
                                                "Cancelled" && (
                                                <div className="alert alert-danger mt-4 mb-0 py-2">

                                                    <strong>
                                                        ✕ Booking Cancelled
                                                    </strong>

                                                    <div className="small mt-1">
                                                        This booking has
                                                        been cancelled.
                                                    </div>

                                                </div>
                                            )}

                                            {booking.status === "Completed" && (
                                                <div className="mt-3 pt-2 border-top">
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-dark w-100 rounded-pill"
                                                        onClick={() =>
                                                            setReviewTargetBookingId(booking._id)
                                                        }
                                                    >
                                                        <i
                                                            className="bi bi-star me-1"
                                                            aria-hidden="true"
                                                        ></i>
                                                        Write a Review
                                                    </button>
                                                </div>
                                            )}

                                        </div>

                                    </div>

                                </div>
                            );
                        })}

                    </div>
                )}

                {/* ================= CLIENT INVOICE & PAYMENT HISTORY ================= */}
                {myInvoices.length > 0 && (
                    <div className="card border-0 shadow-sm mt-5">
                        <div className="card-body p-4">
                            <h4 className="fw-bold mb-1">Invoices &amp; Payment Receipts</h4>
                            <p className="text-muted small mb-3">
                                Download official PDF invoices for all verified Razorpay transactions.
                            </p>
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0 small">
                                    <thead>
                                        <tr>
                                            <th>Invoice #</th>
                                            <th>Service</th>
                                            <th>Total Amount</th>
                                            <th>Paid Now</th>
                                            <th>Total Paid</th>
                                            <th>Balance</th>
                                            <th>Status</th>
                                            <th>Download</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {myInvoices.map((inv) => (
                                            <tr key={inv._id}>
                                                <td>
                                                    <strong>{inv.invoiceNumber}</strong>
                                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                        {new Date(inv.issuedAt).toLocaleDateString("en-IN")}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div>{inv.serviceName}</div>
                                                    <code>{String(inv.bookingId).slice(-8)}</code>
                                                </td>
                                                <td>{formatInr(inv.totalBookingAmount)}</td>
                                                <td className="fw-semibold">{formatInr(inv.amountPaidNow)}</td>
                                                <td className="text-success fw-semibold">{formatInr(inv.totalPaidToDate)}</td>
                                                <td className={inv.remainingBalance > 0 ? "text-danger" : ""}>
                                                    {formatInr(inv.remainingBalance)}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`badge ${
                                                            inv.paymentStatus === "PARTIALLY PAID"
                                                                ? "bg-info text-dark"
                                                                : inv.paymentStatus === "REFUNDED"
                                                                ? "bg-secondary"
                                                                : "bg-success"
                                                        }`}
                                                    >
                                                        {inv.paymentStatus}
                                                    </span>
                                                </td>
                                                <td>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-dark"
                                                        disabled={downloadingInvoiceId === inv._id}
                                                        onClick={async () => {
                                                            try {
                                                                setDownloadingInvoiceId(inv._id);
                                                                await downloadInvoicePdfApi(
                                                                    inv._id,
                                                                    `${inv.invoiceNumber}.pdf`
                                                                );
                                                            } catch (err) {
                                                                setPaymentNotice({
                                                                    type: "danger",
                                                                    text:
                                                                        err.response?.data?.message ||
                                                                        "Failed to download PDF.",
                                                                });
                                                            } finally {
                                                                setDownloadingInvoiceId(null);
                                                            }
                                                        }}
                                                    >
                                                        <i className="bi bi-file-earmark-pdf me-1"></i>
                                                        {downloadingInvoiceId === inv._id ? "..." : "PDF"}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* ================= BOOKING NOTIFICATIONS & REMINDERS ================= */}
                {(notifications.reminders.length > 0 ||
                    notifications.emailLogs.length > 0 ||
                    notifications.whatsappLogs.length > 0) && (
                    <div className="card border-0 shadow-sm mt-4">
                        <div className="card-body p-4">
                            <h4 className="fw-bold mb-1">Booking Notifications</h4>
                            <p className="text-muted small mb-3">
                                Scheduled reminders (3 days, 1 day, and event morning IST) and notification delivery log.
                            </p>

                            <div className="row g-3 small">
                                {notifications.reminders.length > 0 && (
                                    <div className="col-lg-6">
                                        <h6 className="fw-bold mb-2">Upcoming &amp; Sent Reminders</h6>
                                        <div className="d-flex flex-column gap-2">
                                            {notifications.reminders.slice(0, 6).map((rem) => (
                                                <div
                                                    key={rem._id}
                                                    className="border rounded p-2 d-flex justify-content-between align-items-center bg-light"
                                                >
                                                    <div>
                                                        <div className="fw-semibold">
                                                            {rem.bookingId?.packageName ||
                                                                rem.bookingId?.eventType ||
                                                                "Photography Booking"}{" "}
                                                            ({rem.eventDateKey})
                                                        </div>
                                                        <div className="text-muted">
                                                            {rem.reminderType.replace(/_/g, " ")} —{" "}
                                                            {new Date(rem.scheduledFor).toLocaleString("en-IN", {
                                                                timeZone: "Asia/Kolkata",
                                                            })}
                                                        </div>
                                                    </div>
                                                    <span
                                                        className={`badge ${
                                                            rem.status === "Sent"
                                                                ? "bg-success"
                                                                : rem.status === "Cancelled"
                                                                ? "bg-secondary"
                                                                : rem.status === "Failed"
                                                                ? "bg-danger"
                                                                : "bg-info text-dark"
                                                        }`}
                                                    >
                                                        {rem.status}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {(notifications.emailLogs.length > 0 ||
                                    notifications.whatsappLogs.length > 0) && (
                                    <div className="col-lg-6">
                                        <h6 className="fw-bold mb-2">Recent Email &amp; WhatsApp Updates</h6>
                                        <div className="d-flex flex-column gap-2">
                                            {notifications.emailLogs.slice(0, 4).map((em) => (
                                                <div
                                                    key={em._id}
                                                    className="border rounded p-2 d-flex justify-content-between align-items-center"
                                                >
                                                    <div>
                                                        <div className="fw-semibold">
                                                            Email: {em.emailType.replace(/_/g, " ")}
                                                        </div>
                                                        <div className="text-muted text-truncate" style={{ maxWidth: "280px" }}>
                                                            {em.subject}
                                                        </div>
                                                    </div>
                                                    <span
                                                        className={`badge ${
                                                            em.status === "Delivered"
                                                                ? "bg-success"
                                                                : em.status === "Failed" || em.status === "Bounced"
                                                                ? "bg-danger"
                                                                : "bg-primary"
                                                        }`}
                                                    >
                                                        {em.status}
                                                    </span>
                                                </div>
                                            ))}
                                            {notifications.whatsappLogs.slice(0, 4).map((wa) => (
                                                <div
                                                    key={wa._id}
                                                    className="border rounded p-2 d-flex justify-content-between align-items-center"
                                                >
                                                    <div>
                                                        <div className="fw-semibold">
                                                            WhatsApp: {wa.eventType.replace(/_/g, " ")}
                                                        </div>
                                                        <div className="text-muted">{wa.recipientPhone}</div>
                                                    </div>
                                                    <span
                                                        className={`badge ${
                                                            wa.status === "Delivered" || wa.status === "Read"
                                                                ? "bg-success"
                                                                : wa.status === "Sent"
                                                                ? "bg-primary"
                                                                : wa.status === "Not Configured"
                                                                ? "bg-warning text-dark"
                                                                : "bg-secondary"
                                                        }`}
                                                    >
                                                        {wa.status}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <MyReviewsSection
                    preselectedBookingId={reviewTargetBookingId}
                    onClearPreselected={() => setReviewTargetBookingId(null)}
                />

            </div>
        </section>
    );
}

export default MyBookings;