import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Dashboard.css";
import { fetchAdminWhatsAppLogsApi } from "../../services/api";

const STATUS_BADGE = {
    Sent: "bg-primary text-white",
    Delivered: "bg-success text-white",
    Read: "bg-success text-white",
    Failed: "bg-danger text-white",
    "Not Configured": "bg-warning text-dark",
    Skipped: "bg-secondary text-white",
    Queued: "bg-light text-dark border",
};

function WhatsAppManagement() {
    const [logs, setLogs] = useState([]);
    const [configStatus, setConfigStatus] = useState({
        configured: false,
        missingVariables: [],
    });
    const [summary, setSummary] = useState({
        total: 0,
        sent: 0,
        delivered: 0,
        read: 0,
        failed: 0,
        notConfigured: 0,
        skipped: 0,
    });
    const [statusFilter, setStatusFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const loadWhatsApp = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            const data = await fetchAdminWhatsAppLogsApi({
                status: statusFilter,
                search: searchQuery.trim(),
            });
            if (data?.success) {
                setLogs(Array.isArray(data.logs) ? data.logs : []);
                if (data.configStatus) setConfigStatus(data.configStatus);
                if (data.summary) setSummary(data.summary);
            } else {
                setError(data?.message || "Unable to load WhatsApp logs.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to fetch WhatsApp notification logs.");
        } finally {
            setLoading(false);
        }
    }, [statusFilter, searchQuery]);

    useEffect(() => {
        Promise.resolve().then(() => {
            loadWhatsApp();
        });
    }, [loadWhatsApp]);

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
                    <h1 className="fw-bold dashboard-title mb-1">
                        WhatsApp Notification Logs
                    </h1>
                    <p className="text-muted mb-0">
                        Official Meta WhatsApp Business Cloud API template dispatch logs &amp; webhook delivery statuses.
                    </p>
                </div>

                <button
                    type="button"
                    className="btn btn-dark management-btn"
                    disabled={loading}
                    onClick={loadWhatsApp}
                >
                    <i className="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>
                    Refresh Logs
                </button>
            </div>

            {!loading && !configStatus.configured && (
                <div className="alert alert-warning" role="alert">
                    <strong>Meta WhatsApp Cloud API Credentials Required:</strong> Live WhatsApp delivery is currently paused because backend environment variables are missing:{" "}
                    <code>{(configStatus.missingVariables || []).join(", ")}</code>. Events continue to log honestly as{" "}
                    <strong>Not Configured</strong> until valid Meta credentials &amp; approved templates are supplied.
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                </div>
            )}

            <div className="row g-3 mb-4">
                {[
                    { label: "Total Attempts", val: summary.total, cls: "text-dark" },
                    { label: "Sent (Accepted)", val: summary.sent, cls: "text-primary" },
                    { label: "Delivered / Read", val: summary.delivered + summary.read, cls: "text-success" },
                    { label: "Not Configured", val: summary.notConfigured, cls: "text-warning" },
                    { label: "Failed / Opted Out", val: summary.failed + summary.skipped, cls: "text-danger" },
                ].map((s) => (
                    <div className="col-6 col-md-4 col-lg" key={s.label}>
                        <div className="card border-0 shadow-sm h-100">
                            <div className="card-body p-3">
                                <span className="small text-muted d-block">{s.label}</span>
                                <h4 className={`fw-bold mb-0 ${s.cls}`}>
                                    {loading ? "..." : s.val}
                                </h4>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            <div className="card border-0 shadow-sm mb-4">
                <div className="card-body p-3">
                    <div className="row g-2 align-items-center">
                        <div className="col-md-5">
                            <input
                                type="search"
                                className="form-control form-control-sm"
                                placeholder="Search phone, customer, event type, wamid..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                        <div className="col-md-7 d-flex flex-wrap gap-1 justify-content-md-end">
                            {["All", "Sent", "Delivered", "Read", "Failed", "Not Configured", "Skipped"].map(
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

            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    {loading ? (
                        <div className="text-center py-4">
                            <div className="spinner-border" role="status"></div>
                        </div>
                    ) : logs.length === 0 ? (
                        <div className="alert alert-light border text-center mb-0">
                            No WhatsApp notification logs recorded yet.
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead>
                                    <tr>
                                        <th>Timestamp</th>
                                        <th>Event</th>
                                        <th>Recipient (E.164)</th>
                                        <th>Template</th>
                                        <th>Message ID</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {logs.map((log) => (
                                        <tr key={log._id}>
                                            <td>
                                                {new Date(log.createdAt).toLocaleString("en-IN", {
                                                    timeZone: "Asia/Kolkata",
                                                })}
                                            </td>
                                            <td>
                                                <strong>{log.eventType}</strong>
                                                {log.bookingId && (
                                                    <div className="text-muted">
                                                        {log.bookingId.name} —{" "}
                                                        <code>{String(log.bookingId._id).slice(-8)}</code>
                                                    </div>
                                                )}
                                            </td>
                                            <td><code>{log.recipientPhone || "-"}</code></td>
                                            <td>{log.templateName || "-"}</td>
                                            <td>
                                                <code style={{ fontSize: "0.72rem" }}>
                                                    {log.waMessageId || "-"}
                                                </code>
                                            </td>
                                            <td>
                                                <span
                                                    className={`badge ${
                                                        STATUS_BADGE[log.status] || "bg-secondary"
                                                    }`}
                                                >
                                                    {log.status}
                                                </span>
                                                {log.errorMessage && (
                                                    <div className="text-muted mt-1" style={{ fontSize: "0.72rem" }}>
                                                        {log.errorMessage}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default WhatsAppManagement;
