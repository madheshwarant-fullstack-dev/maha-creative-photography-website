import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Dashboard.css";
import {
    fetchAdminRemindersApi,
    triggerDueRemindersApi,
} from "../../services/api";

const STATUS_BADGE = {
    Scheduled: "bg-info text-dark",
    Processing: "bg-warning text-dark",
    Sent: "bg-success text-white",
    Failed: "bg-danger text-white",
    Cancelled: "bg-secondary text-white",
};

const TYPE_LABEL = {
    REMINDER_3_DAYS: "3 Days Before",
    REMINDER_1_DAY: "1 Day Before",
    REMINDER_EVENT_DAY: "Booking Day",
};

function ReminderManagement() {
    const [reminders, setReminders] = useState([]);
    const [summary, setSummary] = useState({
        total: 0,
        scheduled: 0,
        processing: 0,
        sent: 0,
        failed: 0,
        cancelled: 0,
    });
    const [statusFilter, setStatusFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const loadReminders = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            const data = await fetchAdminRemindersApi({
                status: statusFilter,
                search: searchQuery.trim(),
            });
            if (data?.success) {
                setReminders(Array.isArray(data.reminders) ? data.reminders : []);
                if (data.summary) setSummary(data.summary);
            } else {
                setError(data?.message || "Unable to load booking reminders.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to fetch booking reminders.");
        } finally {
            setLoading(false);
        }
    }, [statusFilter, searchQuery]);

    useEffect(() => {
        Promise.resolve().then(() => {
            loadReminders();
        });
    }, [loadReminders]);

    const handleRunDue = async () => {
        try {
            setRunning(true);
            setNotice("");
            const res = await triggerDueRemindersApi();
            const r = res?.result || {};
            setNotice(
                `Reminder check complete: ${r.processed || 0} processed (${r.sent || 0} sent, ${
                    r.failed || 0
                } failed, ${r.cancelled || 0} cancelled).`
            );
            await loadReminders();
        } catch (err) {
            setError(err.response?.data?.message || "Failed to execute reminder cycle.");
        } finally {
            setRunning(false);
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
                            Timezone: Asia/Kolkata
                        </span>
                    </div>
                    <h1 className="fw-bold dashboard-title mb-1">
                        Booking Reminders Automation
                    </h1>
                    <p className="text-muted mb-0">
                        Persistent cron reminders scheduled at 3 days, 1 day, and event morning for confirmed bookings only.
                    </p>
                </div>

                <div className="d-flex gap-2 flex-wrap">
                    <button
                        type="button"
                        className="btn btn-outline-dark"
                        disabled={running || loading}
                        onClick={handleRunDue}
                    >
                        {running ? "Processing Due..." : "Process Due Reminders"}
                    </button>
                    <button
                        type="button"
                        className="btn btn-dark management-btn"
                        disabled={loading}
                        onClick={loadReminders}
                    >
                        Refresh
                    </button>
                </div>
            </div>

            {notice && (
                <div className="alert alert-success alert-dismissible" role="status">
                    {notice}
                    <button
                        type="button"
                        className="btn-close"
                        aria-label="Close"
                        onClick={() => setNotice("")}
                    ></button>
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                </div>
            )}

            <div className="row g-3 mb-4">
                {[
                    { label: "Total Records", val: summary.total, cls: "text-dark" },
                    { label: "Scheduled", val: summary.scheduled, cls: "text-info" },
                    { label: "Sent", val: summary.sent, cls: "text-success" },
                    { label: "Failed", val: summary.failed, cls: "text-danger" },
                    { label: "Cancelled", val: summary.cancelled, cls: "text-secondary" },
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
                                placeholder="Search client, booking ID, reminder type..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                        <div className="col-md-7 d-flex flex-wrap gap-1 justify-content-md-end">
                            {["All", "Scheduled", "Sent", "Failed", "Cancelled"].map((st) => (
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

            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    {loading ? (
                        <div className="text-center py-4">
                            <div className="spinner-border" role="status"></div>
                        </div>
                    ) : reminders.length === 0 ? (
                        <div className="alert alert-light border text-center mb-0">
                            No reminders found for the selected criteria.
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead>
                                    <tr>
                                        <th>Booking</th>
                                        <th>Event Date (IST)</th>
                                        <th>Stage</th>
                                        <th>Scheduled Run</th>
                                        <th>Channels</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {reminders.map((rem) => (
                                        <tr key={rem._id}>
                                            <td>
                                                <strong>{rem.bookingId?.name || "Customer"}</strong>
                                                <div className="text-muted">
                                                    {rem.bookingId?.packageName ||
                                                        rem.bookingId?.eventType ||
                                                        ""}{" "}
                                                    ({rem.bookingId?.status || "-"})
                                                </div>
                                                <code>{String(rem.bookingId?._id || rem.bookingId).slice(-8)}</code>
                                            </td>
                                            <td>{rem.eventDateKey}</td>
                                            <td>
                                                <span className="fw-semibold">
                                                    {TYPE_LABEL[rem.reminderType] || rem.reminderType}
                                                </span>
                                            </td>
                                            <td>
                                                {new Date(rem.scheduledFor).toLocaleString("en-IN", {
                                                    timeZone: "Asia/Kolkata",
                                                })}
                                            </td>
                                            <td>
                                                <div>Email: <strong>{rem.channels?.email?.status || "Pending"}</strong></div>
                                                <div>WhatsApp: <strong>{rem.channels?.whatsapp?.status || "Pending"}</strong></div>
                                            </td>
                                            <td>
                                                <span
                                                    className={`badge ${
                                                        STATUS_BADGE[rem.status] || "bg-secondary"
                                                    }`}
                                                >
                                                    {rem.status}
                                                </span>
                                                {(rem.lastError || rem.cancelledReason) && (
                                                    <div className="text-muted mt-1" style={{ fontSize: "0.72rem" }}>
                                                        {rem.lastError || rem.cancelledReason}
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

export default ReminderManagement;
