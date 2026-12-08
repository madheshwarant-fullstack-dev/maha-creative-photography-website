import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    fetchBookingPaymentsApi,
    fetchMyInvoicesApi,
    downloadInvoicePdfApi,
} from "../../services/api";
import {
    formatInr,
    getBookingBadgeMeta,
    getPaymentBadgeMeta,
} from "../../utils/razorpay";

function BookingSuccess() {
    const { bookingId } = useParams();
    const navigate = useNavigate();

    const [booking, setBooking] = useState(null);
    const [payments, setPayments] = useState([]);
    const [invoices, setInvoices] = useState([]);
    const [downloadingId, setDownloadingId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const loadBookingReceipt = useCallback(async () => {
        if (!bookingId) {
            setError("Booking ID is missing.");
            setLoading(false);
            return;
        }

        try {
            setLoading(true);
            setError("");
            const [data, invData] = await Promise.all([
                fetchBookingPaymentsApi(bookingId),
                fetchMyInvoicesApi().catch(() => ({ success: false, invoices: [] })),
            ]);
            if (data?.success && data.booking) {
                setBooking(data.booking);
                setPayments(Array.isArray(data.payments) ? data.payments : []);
                const allInv = Array.isArray(invData?.invoices) ? invData.invoices : [];
                setInvoices(
                    allInv.filter((i) => String(i.bookingId) === String(data.booking._id))
                );
            } else {
                setError(data?.message || "Unable to verify booking payment details.");
            }
        } catch (err) {
            if (err.response?.status === 401) {
                localStorage.removeItem("token");
                localStorage.removeItem("user");
                navigate("/login");
                return;
            }
            setError(
                err.response?.data?.message ||
                    err.message ||
                    "Failed to retrieve booking confirmation from the server."
            );
        } finally {
            setLoading(false);
        }
    }, [bookingId, navigate]);

    useEffect(() => {
        Promise.resolve().then(() => {
            loadBookingReceipt();
        });
    }, [loadBookingReceipt]);

    if (loading) {
        return (
            <section className="py-5">
                <div className="container text-center py-5">
                    <div className="spinner-border text-dark" role="status">
                        <span className="visually-hidden">Verifying booking confirmation...</span>
                    </div>
                    <p className="text-muted mt-3">
                        Verifying your booking and payment status with the server...
                    </p>
                </div>
            </section>
        );
    }

    if (error || !booking) {
        return (
            <section className="py-5">
                <div className="container">
                    <div className="card border-0 shadow-sm mx-auto" style={{ maxWidth: "640px" }}>
                        <div className="card-body p-4 p-md-5 text-center">
                            <div className="text-danger fs-1 mb-3">
                                <i className="bi bi-exclamation-circle-fill" aria-hidden="true"></i>
                            </div>
                            <h3 className="fw-bold mb-2">Unable to Load Booking Confirmation</h3>
                            <p className="text-muted mb-4">{error || "Booking record unavailable."}</p>
                            <div className="d-flex justify-content-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    className="btn btn-dark"
                                    onClick={() => navigate("/my-bookings")}
                                >
                                    Go to My Bookings
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary"
                                    onClick={loadBookingReceipt}
                                >
                                    Retry Check
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        );
    }

    const totalAmount =
        Math.max(
            0,
            Number(booking.totalAmount) > 0
                ? Number(booking.totalAmount)
                : Number(booking.packagePrice || 0)
        ) || 0;
    const paidAmount = Math.max(0, Number(booking.paidAmount || 0) || 0);
    const remainingAmount = Math.max(
        0,
        Number(booking.remainingAmount ?? totalAmount - paidAmount) || 0
    );
    const isVerifiedPaid = Boolean(booking.paymentVerified || paidAmount > 0);
    const bookingBadge = getBookingBadgeMeta(booking.status);
    const paymentBadge = getPaymentBadgeMeta(booking.paymentStatus, paidAmount, remainingAmount);
    const latestVerifiedTx =
        payments.find((tx) => tx.status === "Paid") ||
        (booking.razorpayPaymentId
            ? {
                  razorpayPaymentId: booking.razorpayPaymentId,
                  amount: booking.requestedAmount || paidAmount,
                  paymentDate: booking.paymentDate,
                  paymentType: booking.paymentType,
              }
            : null);

    if (!isVerifiedPaid) {
        return (
            <section className="py-5">
                <div className="container">
                    <div className="card border-0 shadow-sm mx-auto" style={{ maxWidth: "680px" }}>
                        <div className="card-body p-4 p-md-5 text-center">
                            <div className="text-warning fs-1 mb-3">
                                <i className="bi bi-hourglass-split" aria-hidden="true"></i>
                            </div>
                            <h3 className="fw-bold mb-2">Payment Still Pending Confirmation</h3>
                            <p className="text-muted mb-3">
                                Booking <code>{booking._id}</code> is saved, but Razorpay payment has not
                                been verified yet. Your booking will be confirmed as soon as payment
                                succeeds.
                            </p>
                            <div className="d-flex justify-content-center gap-2 mb-4">
                                <span className={`badge ${bookingBadge.className}`}>
                                    {bookingBadge.label}
                                </span>
                                <span className={`badge ${paymentBadge.className}`}>
                                    {paymentBadge.label}
                                </span>
                            </div>
                            <div className="d-flex justify-content-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    className="btn btn-dark"
                                    onClick={() => navigate(`/booking?bookingId=${booking._id}`)}
                                >
                                    Resume &amp; Complete Payment
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-outline-dark"
                                    onClick={() => navigate("/my-bookings")}
                                >
                                    Go to My Bookings
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="py-5">
            <div className="container">
                <div className="card border-0 shadow-sm mx-auto" style={{ maxWidth: "780px" }}>
                    <div className="card-body p-4 p-md-5">
                        <div className="text-center mb-4">
                            <div className="text-success fs-1 mb-2">
                                <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
                            </div>
                            <h2 className="fw-bold mb-2">Booking Confirmed!</h2>
                            <p className="text-muted mb-3">
                                Thank you, <strong>{booking.name}</strong>. Your Razorpay payment has been
                                verified and a receipt email has been queued to{" "}
                                <strong>{booking.email}</strong>.
                            </p>
                            <div className="d-flex justify-content-center gap-2 flex-wrap">
                                <span className={`badge fs-6 ${bookingBadge.className}`}>
                                    {bookingBadge.label}
                                </span>
                                <span className={`badge fs-6 ${paymentBadge.className}`}>
                                    {paymentBadge.label}
                                </span>
                            </div>
                        </div>

                        <div className="bg-light rounded border p-3 p-md-4 mb-4">
                            <h5 className="fw-bold mb-3">Booking &amp; Payment Summary</h5>
                            <div className="row g-3 small">
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Booking ID</span>
                                    <code>{booking._id}</code>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Package</span>
                                    <strong>{booking.packageName || booking.eventType}</strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Event Date &amp; Time</span>
                                    <strong>
                                        {booking.eventDateKey ||
                                            new Date(booking.eventDate).toLocaleDateString("en-IN")}
                                        {booking.eventTime && booking.eventEndTime
                                            ? ` (${booking.eventTime} – ${booking.eventEndTime})`
                                            : ""}
                                    </strong>
                                </div>
                                <div className="col-sm-6">
                                    <span className="text-muted d-block">Location</span>
                                    <strong>{booking.location}</strong>
                                </div>
                                <div className="col-sm-4">
                                    <span className="text-muted d-block">Total Package Price</span>
                                    <strong className="fs-6">{formatInr(totalAmount)}</strong>
                                </div>
                                <div className="col-sm-4">
                                    <span className="text-muted d-block">Total Paid</span>
                                    <strong className="fs-6 text-success">{formatInr(paidAmount)}</strong>
                                </div>
                                <div className="col-sm-4">
                                    <span className="text-muted d-block">Remaining Balance</span>
                                    <strong
                                        className={`fs-6 ${
                                            remainingAmount > 0 ? "text-danger" : "text-muted"
                                        }`}
                                    >
                                        {formatInr(remainingAmount)}
                                    </strong>
                                </div>
                                {latestVerifiedTx?.razorpayPaymentId && (
                                    <div className="col-12 pt-2 border-top">
                                        <span className="text-muted d-block">Latest Razorpay Payment ID</span>
                                        <code>{latestVerifiedTx.razorpayPaymentId}</code>
                                    </div>
                                )}
                            </div>
                        </div>

                        {payments.length > 0 && (
                            <div className="mb-4">
                                <h6 className="fw-bold mb-2">Verified Payment History</h6>
                                <div className="table-responsive">
                                    <table className="table table-sm table-bordered align-middle mb-0 small">
                                        <thead className="table-light">
                                            <tr>
                                                <th>Date</th>
                                                <th>Type</th>
                                                <th>Amount</th>
                                                <th>Status</th>
                                                <th>Transaction ID</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {payments.map((tx) => (
                                                <tr key={tx._id}>
                                                    <td>
                                                        {tx.paymentDate || tx.createdAt
                                                            ? new Date(
                                                                  tx.paymentDate || tx.createdAt
                                                              ).toLocaleString("en-IN")
                                                            : "-"}
                                                    </td>
                                                    <td>{tx.paymentType}</td>
                                                    <td className="fw-semibold">{formatInr(tx.amount)}</td>
                                                    <td>
                                                        <span
                                                            className={`badge ${
                                                                tx.status === "Paid"
                                                                    ? "bg-success"
                                                                    : tx.status === "Failed"
                                                                    ? "bg-danger"
                                                                    : "bg-secondary"
                                                            }`}
                                                        >
                                                            {tx.status === "Paid" ? "Verified Paid" : tx.status}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <code>{tx.razorpayPaymentId || tx.razorpayOrderId}</code>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        <div className="d-flex justify-content-center gap-2 flex-wrap">
                            {invoices.map((inv) => (
                                <button
                                    key={inv._id}
                                    type="button"
                                    className="btn btn-outline-success px-4"
                                    disabled={downloadingId === inv._id}
                                    onClick={async () => {
                                        try {
                                            setDownloadingId(inv._id);
                                            await downloadInvoicePdfApi(
                                                inv._id,
                                                `${inv.invoiceNumber}.pdf`
                                            );
                                        } finally {
                                            setDownloadingId(null);
                                        }
                                    }}
                                >
                                    <i className="bi bi-file-earmark-pdf me-2" aria-hidden="true"></i>
                                    {downloadingId === inv._id
                                        ? "Downloading..."
                                        : `Download Invoice (${inv.invoiceNumber})`}
                                </button>
                            ))}
                            <button
                                type="button"
                                className="btn btn-dark px-4"
                                onClick={() => navigate("/my-bookings")}
                            >
                                {remainingAmount > 0
                                    ? "View My Bookings / Pay Balance"
                                    : "Go to My Bookings"}
                            </button>
                            <button
                                type="button"
                                className="btn btn-outline-dark px-4"
                                onClick={() => navigate("/packages")}
                            >
                                Browse Packages
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

export default BookingSuccess;
