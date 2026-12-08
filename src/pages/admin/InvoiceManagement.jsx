import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Dashboard.css";
import {
    fetchAdminInvoicesApi,
    downloadInvoicePdfApi,
    issueRefundCreditNoteApi,
} from "../../services/api";
import { formatInr } from "../../utils/razorpay";

const STATUS_BADGE = {
    PAID: "bg-success text-white",
    "PARTIALLY PAID": "bg-info text-dark",
    "FULLY PAID": "bg-success text-white",
    REFUNDED: "bg-secondary text-white",
};

function InvoiceManagement() {
    const [invoices, setInvoices] = useState([]);
    const [unpaidBookings, setUnpaidBookings] = useState([]);
    const [summary, setSummary] = useState({
        totalInvoices: 0,
        paidInvoices: 0,
        partiallyPaidInvoices: 0,
        refundedInvoices: 0,
        unpaidBookingsCount: 0,
    });
    const [statusFilter, setStatusFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState({ type: "", text: "" });

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 260);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const loadInvoices = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            const data = await fetchAdminInvoicesApi({
                status: statusFilter,
                search: debouncedSearch,
            });
            if (data?.success) {
                setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
                setUnpaidBookings(
                    Array.isArray(data.unpaidBookings) ? data.unpaidBookings : []
                );
                if (data.summary) setSummary(data.summary);
            } else {
                setError(data?.message || "Unable to load invoices.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load invoice records.");
        } finally {
            setLoading(false);
        }
    }, [statusFilter, debouncedSearch]);

    useEffect(() => {
        Promise.resolve().then(() => {
            loadInvoices();
        });
    }, [loadInvoices]);

    const handleDownloadPdf = async (inv) => {
        try {
            setBusyId(inv._id);
            await downloadInvoicePdfApi(inv._id, `${inv.invoiceNumber}.pdf`);
        } catch (err) {
            setNotice({
                type: "danger",
                text: err.response?.data?.message || "Failed to download PDF invoice.",
            });
        } finally {
            setBusyId(null);
        }
    };

    const handleIssueCreditNote = async (inv) => {
        const confirmed = window.confirm(
            `Issue refund Credit Note for booking ${inv.bookingId} (${formatInr(
                inv.totalPaidToDate
            )})? Original verified invoice history will remain intact.`
        );
        if (!confirmed) return;

        try {
            setBusyId(inv._id);
            setNotice({ type: "", text: "" });
            const res = await issueRefundCreditNoteApi(inv.bookingId, {
                refundAmount: inv.totalPaidToDate,
                reason: `Refund issued for invoice ${inv.invoiceNumber}`,
            });
            setNotice({
                type: "success",
                text: res?.message || "Refund Credit Note issued.",
            });
            await loadInvoices();
        } catch (err) {
            setNotice({
                type: "danger",
                text: err.response?.data?.message || "Failed to issue credit note.",
            });
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div className="container py-5 admin-dashboard">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
                <div>
                    <div className="mb-2">
                        <Link to="/admin/dashboard" className="btn btn-outline-dark btn-sm">
                            <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
                            Back to Dashboard
                        </Link>
                    </div>
                    <h1 className="fw-bold dashboard-title mb-1">Invoice Management</h1>
                    <p className="text-muted mb-0">
                        View verified Razorpay invoices and payment receipts, track unpaid bookings, and download PDFs.
                    </p>
                </div>

                <button
                    type="button"
                    className="btn btn-dark management-btn"
                    disabled={loading}
                    onClick={loadInvoices}
                >
                    <i className="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>
                    Refresh Invoices
                </button>
            </div>

            {notice.text && (
                <div
                    className={`alert alert-${
                        notice.type === "danger" ? "danger" : "success"
                    } alert-dismissible`}
                    role="status"
                >
                    {notice.text}
                    <button
                        type="button"
                        className="btn-close"
                        aria-label="Close"
                        onClick={() => setNotice({ type: "", text: "" })}
                    ></button>
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                </div>
            )}

            {/* Summary Metrics */}
            <div className="row g-3 mb-4">
                {[
                    { label: "Total Invoices", value: summary.totalInvoices, color: "text-dark" },
                    { label: "Paid / Settled", value: summary.paidInvoices, color: "text-success" },
                    {
                        label: "Partially Paid",
                        value: summary.partiallyPaidInvoices,
                        color: "text-info",
                    },
                    {
                        label: "Unpaid Bookings",
                        value: summary.unpaidBookingsCount,
                        color: "text-danger",
                    },
                    { label: "Credit Notes / Refunded", value: summary.refundedInvoices, color: "text-secondary" },
                ].map((stat) => (
                    <div className="col-6 col-md-4 col-lg" key={stat.label}>
                        <div className="card border-0 shadow-sm h-100">
                            <div className="card-body p-3">
                                <span className="small text-muted d-block">{stat.label}</span>
                                <h4 className={`fw-bold mb-0 ${stat.color}`}>
                                    {loading ? "..." : stat.value}
                                </h4>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Search & Filters */}
            <div className="card border-0 shadow-sm mb-4">
                <div className="card-body p-3">
                    <div className="row g-2 align-items-center">
                        <div className="col-md-5">
                            <input
                                type="search"
                                className="form-control form-control-sm"
                                placeholder="Search invoice number, customer, email, booking ID, Razorpay ID..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                        <div className="col-md-7 d-flex flex-wrap gap-1 justify-content-md-end">
                            {[
                                { key: "All", label: "All" },
                                { key: "PAID", label: "Paid (Full)" },
                                { key: "PARTIALLY PAID", label: "Partially Paid" },
                                { key: "FULLY PAID", label: "Settled Balance" },
                                { key: "UNPAID", label: "Unpaid Bookings" },
                                { key: "REFUNDED", label: "Refunded" },
                            ].map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    className={`btn btn-sm rounded-pill px-3 ${
                                        statusFilter === opt.key
                                            ? "btn-dark"
                                            : "btn-outline-secondary"
                                    }`}
                                    onClick={() => setStatusFilter(opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Verified Invoices Table */}
            {statusFilter !== "UNPAID" && (
                <div className="card border-0 shadow-sm mb-4">
                    <div className="card-body">
                        <h5 className="fw-bold mb-3">Verified Invoices &amp; Payment Receipts</h5>
                        {loading ? (
                            <div className="text-center py-4">
                                <div className="spinner-border" role="status"></div>
                            </div>
                        ) : invoices.length === 0 ? (
                            <div className="alert alert-light border text-center mb-0">
                                No invoices match the selected filter.
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0 small">
                                    <thead>
                                        <tr>
                                            <th>Invoice #</th>
                                            <th>Customer</th>
                                            <th>Booking &amp; Service</th>
                                            <th>Total</th>
                                            <th>Paid Now</th>
                                            <th>Total Paid</th>
                                            <th>Balance</th>
                                            <th>Status</th>
                                            <th>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {invoices.map((inv) => (
                                            <tr key={inv._id}>
                                                <td>
                                                    <strong>{inv.invoiceNumber}</strong>
                                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                        {new Date(inv.issuedAt).toLocaleDateString("en-IN")}
                                                    </div>
                                                </td>
                                                <td>
                                                    <strong>{inv.customerName}</strong>
                                                    <div className="text-muted">{inv.customerEmail}</div>
                                                </td>
                                                <td>
                                                    <div>{inv.serviceName}</div>
                                                    <code>{String(inv.bookingId).slice(-8)}</code>
                                                    {inv.razorpayPaymentId && (
                                                        <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                            {inv.razorpayPaymentId}
                                                        </div>
                                                    )}
                                                </td>
                                                <td>{formatInr(inv.totalBookingAmount)}</td>
                                                <td className="fw-semibold">{formatInr(inv.amountPaidNow)}</td>
                                                <td className="text-success fw-semibold">
                                                    {formatInr(inv.totalPaidToDate)}
                                                </td>
                                                <td className={inv.remainingBalance > 0 ? "text-danger fw-semibold" : ""}>
                                                    {formatInr(inv.remainingBalance)}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`badge ${
                                                            STATUS_BADGE[inv.paymentStatus] || "bg-dark"
                                                        }`}
                                                    >
                                                        {inv.paymentStatus}
                                                    </span>
                                                </td>
                                                <td>
                                                    <div className="d-flex gap-1">
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-dark"
                                                            disabled={busyId === inv._id}
                                                            onClick={() => handleDownloadPdf(inv)}
                                                        >
                                                            <i className="bi bi-file-earmark-pdf me-1"></i>
                                                            PDF
                                                        </button>
                                                        {inv.invoiceType !== "CREDIT_NOTE" &&
                                                            inv.paymentStatus !== "REFUNDED" &&
                                                            inv.totalPaidToDate > 0 && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-outline-secondary"
                                                                    disabled={busyId === inv._id}
                                                                    onClick={() => handleIssueCreditNote(inv)}
                                                                >
                                                                    Refund Note
                                                                </button>
                                                            )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Unpaid Bookings Awaiting Payment (No fake invoices created) */}
            {(statusFilter === "UNPAID" || (statusFilter === "All" && unpaidBookings.length > 0)) && (
                <div className="card border-0 shadow-sm">
                    <div className="card-body">
                        <h5 className="fw-bold mb-1">Bookings Without Paid Invoices</h5>
                        <p className="text-muted small mb-3">
                            Invoices are issued only after verified Razorpay payment. These active bookings have ₹0 verified payments so far.
                        </p>
                        {unpaidBookings.length === 0 ? (
                            <div className="alert alert-light border text-center mb-0">
                                All active bookings have verified payments.
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0 small">
                                    <thead>
                                        <tr>
                                            <th>Booking ID</th>
                                            <th>Customer</th>
                                            <th>Package / Event</th>
                                            <th>Total Amount</th>
                                            <th>Booking Status</th>
                                            <th>Payment Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {unpaidBookings.map((b) => (
                                            <tr key={b._id}>
                                                <td><code>{String(b._id).slice(-8)}</code></td>
                                                <td>
                                                    <strong>{b.name}</strong>
                                                    <div className="text-muted">{b.email}</div>
                                                </td>
                                                <td>{b.packageName || b.eventType}</td>
                                                <td className="fw-semibold text-danger">
                                                    {formatInr(Number(b.totalAmount) > 0 ? b.totalAmount : b.packagePrice)}
                                                </td>
                                                <td><span className="badge bg-secondary">{b.status}</span></td>
                                                <td><span className="badge bg-warning text-dark">Payment Pending</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default InvoiceManagement;
