import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Dashboard.css";
import {
    fetchAdminEmailLogsApi,
    retryFailedEmailApi,
} from "../../services/api";

const STATUS_BADGE = {
    Delivered: "bg-success text-white",
    Sent: "bg-primary text-white",
    Queued: "bg-light text-dark border",
    Processing: "bg-info text-dark",
    Deferred: "bg-warning text-dark",
    Failed: "bg-danger text-white",
    Bounced: "bg-danger text-white",
    Complained: "bg-dark text-white",
};

function EmailMonitoring() {
    const [logs, setLogs] = useState([]);
    const [providerInfo, setProviderInfo] = useState({
        provider: "nodemailer-smtp",
        webhookTrackingSupported: false,
    });
    const [summary, setSummary] = useState({
        total: 0,
        delivered: 0,
        failed: 0,
        bounced: 0,
        pendingAndSent: 0,
        deliveryRatePercent: 0,
    });
    const [statusFilter, setStatusFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [retryingId, setRetryingId] = useState(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState({ type: "", text: "" });

    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 260);
        return () => clearTimeout(t);
    }, [searchQuery]);

    const loadEmailLogs = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            const data = await fetchAdminEmailLogsApi({
                status: statusFilter,
                search: debouncedSearch,
            });
            if (data?.success) {
                setLogs(Array.isArray(data.logs) ? data.logs : []);
                if (data.providerInfo) setProviderInfo(data.providerInfo);
                if (data.summary) setSummary(data.summary);
            } else {
                setError(data?.message || "Unable to load email logs.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load email monitoring data.");
        } finally {
            setLoading(false);
        }
    }, [statusFilter, debouncedSearch]);

    useEffect(() => {
        Promise.resolve().then(() => {
            loadEmailLogs();
        });
    }, [loadEmailLogs]);

    const handleRetryEmail = async (log) => {
        try {
            setRetryingId(log._id);
            setNotice({ type: "", text: "" });
            const res = await retryFailedEmailApi(log._id);
            setNotice({
                type: res?.success ? "success" : "warning",
                text: res?.message || "Retry request processed.",
            });
            await loadEmailLogs();
        } catch (err) {
            setNotice({
                type: "danger",
                text: err.response?.data?.message || "Email retry failed.",
            });
        } finally {
            setRetryingId(null);
        }
    };

    return (
        <div className="container py-5 admin-dashboard">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
                <div>
                    <div className="mb-2 d-flex align-items-center gap-2">
                        <Link to="/admin/dashboard" className="btn btn-outline-dark btn-sm">
                            <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
                            Back to Dashboard
                        </Link>
                        <span className="badge bg-light text-dark border">
                            Active Provider: {providerInfo.provider}
                        </span>
                    </div>
                    <h1 className="fw-bold dashboard-title mb-1">
                        Email Delivery Monitoring
                    </h1>
                    <p className="text-muted mb-0">
                        Track transactional email attempts, retries, bounces, and provider-verified delivery webhooks.
                    </p>
                </div>

                <button
                    type="button"
                    className="btn btn-dark management-btn"
                    disabled={loading}
                    onClick={loadEmailLogs}
                >
                    <i className="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>
                    Refresh Monitoring
                </button>
            </div>

            {!providerInfo.webhookTrackingSupported && (
                <div className="alert alert-info small" role="note">
                    <strong>Note on Delivery Status:</strong> Current provider (<code>{providerInfo.provider}</code>) reports SMTP acceptance as{" "}
                    <strong>Sent</strong> rather than claiming inbox delivery. Configure{" "}
                    <code>RESEND_API_KEY</code> + <code>RESEND_WEBHOOK_SECRET</code> or{" "}
                    <code>SENDGRID_API_KEY</code> + <code>SENDGRID_WEBHOOK_SECRET</code> to receive real{" "}
                    <strong>Delivered / Bounced / Deferred</strong> webhook confirmations.
                </div>
            )}

            {notice.text && (
                <div
                    className={`alert alert-${
                        notice.type === "danger"
                            ? "danger"
                            : notice.type === "warning"
                            ? "warning"
                            : "success"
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

            {/* Metrics */}
            <div className="row g-3 mb-4">
                {[
                    { label: "Total Emails", val: summary.total, cls: "text-dark" },
                    { label: "Delivered (Webhook)", val: summary.delivered, cls: "text-success" },
                    { label: "Sent / Pending", val: summary.pendingAndSent, cls: "text-primary" },
                    { label: "Failed", val: summary.failed, cls: "text-danger" },
                    { label: "Bounced", val: summary.bounced, cls: "text-danger" },
                    {
                        label: "Confirmed Delivery %",
                        val: `${summary.deliveryRatePercent || 0}%`,
                        cls: "text-dark",
                    },
                ].map((m) => (
                    <div className="col-6 col-md-4 col-lg-2" key={m.label}>
                        <div className="card border-0 shadow-sm h-100">
                            <div className="card-body p-3">
                                <span className="small text-muted d-block">{m.label}</span>
                                <h4 className={`fw-bold mb-0 ${m.cls}`}>
                                    {loading ? "..." : m.val}
                                </h4>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Filters */}
            <div className="card border-0 shadow-sm mb-4">
                <div className="card-body p-3">
                    <div className="row g-2 align-items-center">
                        <div className="col-md-5">
                            <input
                                type="search"
                                className="form-control form-control-sm"
                                placeholder="Search customer email, subject, email type, booking ID..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                        <div className="col-md-7 d-flex flex-wrap gap-1 justify-content-md-end">
                            {["All", "Delivered", "Sent", "Pending", "Failed", "Bounced"].map(
                                (st) => (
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
                                )
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Activity Table */}
            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    {loading ? (
                        <div className="text-center py-4">
                            <div className="spinner-border" role="status"></div>
                        </div>
                    ) : logs.length === 0 ? (
                        <div className="alert alert-light border text-center mb-0">
                            No monitored email activity recorded yet.
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead>
                                    <tr>
                                        <th>Timestamp</th>
                                        <th>Customer Email</th>
                                        <th>Subject &amp; Type</th>
                                        <th>Booking ID</th>
                                        <th>Status</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {logs.map((log) => {
                                        const canRetry =
                                            ["Failed", "Deferred"].includes(log.status) &&
                                            !log.isPermanentFailure &&
                                            log.attempts < log.maxAttempts;

                                        return (
                                            <tr key={log._id}>
                                                <td>
                                                    {new Date(
                                                        log.sentAt || log.createdAt
                                                    ).toLocaleString("en-IN", {
                                                        timeZone: "Asia/Kolkata",
                                                    })}
                                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                        {log.provider} · {log.attempts}/{log.maxAttempts} tries
                                                    </div>
                                                </td>
                                                <td><strong>{log.recipientEmail}</strong></td>
                                                <td>
                                                    <div>{log.subject}</div>
                                                    <span className="badge bg-light text-dark border mt-1">
                                                        {log.emailType}
                                                    </span>
                                                </td>
                                                <td>
                                                    {log.bookingId ? (
                                                        <code>{String(log.bookingId._id || log.bookingId).slice(-8)}</code>
                                                    ) : (
                                                        "-"
                                                    )}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`badge ${
                                                            STATUS_BADGE[log.status] || "bg-secondary"
                                                        }`}
                                                    >
                                                        {log.status}
                                                    </span>
                                                    {log.failureReason && (
                                                        <div
                                                            className="text-danger mt-1"
                                                            style={{ fontSize: "0.72rem", maxWidth: "240px" }}
                                                        >
                                                            {log.failureReason}
                                                        </div>
                                                    )}
                                                </td>
                                                <td>
                                                    {canRetry ? (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-dark"
                                                            disabled={retryingId === log._id}
                                                            onClick={() => handleRetryEmail(log)}
                                                        >
                                                            {retryingId === log._id ? "Retrying..." : "Retry"}
                                                        </button>
                                                    ) : (
                                                        <span className="text-muted">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default EmailMonitoring;
