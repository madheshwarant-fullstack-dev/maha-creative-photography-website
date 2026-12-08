import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Dashboard.css";
import {
    API_URL,
    fetchAdminReviews,
    fetchAdminInvoicesApi,
    fetchAdminRemindersApi,
    fetchAdminWhatsAppLogsApi,
    fetchAdminEmailLogsApi,
} from "../../services/api";
import { formatInr, normalizePaymentStatusKey } from "../../utils/razorpay";

function Dashboard() {
    const navigate = useNavigate();

    let user = null;
    try {
        const stored = localStorage.getItem("user");
        user = stored ? JSON.parse(stored) : null;
    } catch {
        user = null;
    }

    const [stats, setStats] = useState({
        packages: 0,
        gallery: 0,
        users: 0,
        messages: 0,
        unreadMessages: 0,
        reviewsCount: 0,
        averageRating: 0,
        invoicesCount: 0,
        remindersScheduled: 0,
        remindersSent: 0,
        waLogsCount: 0,
        waConfigured: false,
        emailTotal: 0,
        emailFailed: 0,
        bookings: 0,
        pending: 0,
        confirmed: 0,
        completed: 0,
        cancelled: 0,
        bufferMinutes: 0,
        revenueCollected: 0,
        outstandingBalance: 0,
        paidBookings: 0,
        advancePaidBookings: 0,
    });

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // ================= FETCH DASHBOARD DATA =================

    const fetchDashboardData = useCallback(async () => {
        try {
            setLoading(true);
            setError("");

            const token = localStorage.getItem("token");

            // Packages and Gallery are public
            // Bookings require Admin JWT

            const [
                packagesResponse,
                galleryResponse,
                bookingsResponse,
                usersResponse,
                messagesResponse,
                reviewsData,
                invoicesData,
                remindersData,
                waLogsData,
                emailLogsData,
            ] = await Promise.all([
                fetch(`${API_URL}/api/packages`),

                fetch(`${API_URL}/api/gallery`),

                fetch(`${API_URL}/api/bookings`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                }),

                fetch(`${API_URL}/api/auth/users`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                }).catch(() => null),

                fetch(`${API_URL}/api/messages`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                }).catch(() => null),

                fetchAdminReviews({ rating: "All", search: "" }).catch(() => ({
                    success: false,
                    stats: { totalReviews: 0, averageRating: 0 },
                })),

                fetchAdminInvoicesApi({}).catch(() => ({
                    success: false,
                    summary: { totalInvoices: 0 },
                })),

                fetchAdminRemindersApi({}).catch(() => ({
                    success: false,
                    summary: { scheduled: 0, sent: 0 },
                })),

                fetchAdminWhatsAppLogsApi({}).catch(() => ({
                    success: false,
                    configStatus: { configured: false },
                    summary: { total: 0 },
                })),

                fetchAdminEmailLogsApi({}).catch(() => ({
                    success: false,
                    summary: { total: 0, failed: 0 },
                })),
            ]);

            const packagesData = await packagesResponse.json();
            const galleryData = await galleryResponse.json();
            const bookingsData = await bookingsResponse.json();
            const usersData =
                usersResponse && usersResponse.ok ? await usersResponse.json() : {};
            const messagesData =
                messagesResponse && messagesResponse.ok
                    ? await messagesResponse.json()
                    : {};

            // ================= CHECK BOOKING AUTH =================

            if (!bookingsResponse.ok) {
                throw new Error(
                    bookingsData.message ||
                    "Failed to fetch bookings"
                );
            }

            const packages = packagesData.success
                ? packagesData.packages
                : [];

            const gallery = galleryData.success
                ? galleryData.gallery
                : [];

            const bookings = bookingsData.success
                ? bookingsData.bookings
                : [];

            const usersList = Array.isArray(usersData?.users) ? usersData.users : [];
            const messagesList = Array.isArray(messagesData?.messages)
                ? messagesData.messages
                : [];
            const reviewStats = reviewsData?.stats || { totalReviews: 0, averageRating: 0 };

            // ================= SET STATISTICS =================

            setStats({
                packages: packages.length,

                gallery: gallery.length,

                users: usersList.length,

                messages: messagesList.length,

                unreadMessages: messagesList.filter((m) => m.status === "New").length,

                reviewsCount: Number(reviewStats.totalReviews || 0),

                averageRating: Number(reviewStats.averageRating || 0),

                invoicesCount: Number(invoicesData?.summary?.totalInvoices || 0),

                remindersScheduled: Number(remindersData?.summary?.scheduled || 0),

                remindersSent: Number(remindersData?.summary?.sent || 0),

                waLogsCount: Number(waLogsData?.summary?.total || 0),

                waConfigured: Boolean(waLogsData?.configStatus?.configured),

                emailTotal: Number(emailLogsData?.summary?.total || 0),

                emailFailed: Number(emailLogsData?.summary?.failed || 0),

                bookings: bookings.length,

                bufferMinutes: Number(bookingsData.bufferMinutes || 0),

                pending: bookings.filter(
                    (booking) =>
                        booking.status === "Pending"
                ).length,

                confirmed: bookings.filter(
                    (booking) =>
                        booking.status === "Confirmed"
                ).length,

                completed: bookings.filter(
                    (booking) =>
                        booking.status === "Completed"
                ).length,

                cancelled: bookings.filter(
                    (booking) =>
                        booking.status === "Cancelled"
                ).length,

                revenueCollected: bookings.reduce(
                    (sum, booking) => sum + (Number(booking.paidAmount) || 0),
                    0
                ),

                outstandingBalance: bookings.reduce((sum, booking) => {
                    const paid = Number(booking.paidAmount || 0);
                    const total =
                        Number(booking.totalAmount) > 0
                            ? Number(booking.totalAmount)
                            : Number(booking.packagePrice || 0);
                    const rem = Math.max(0, Number(booking.remainingAmount ?? total - paid) || 0);
                    const payKey = normalizePaymentStatusKey(booking.paymentStatus, paid, rem);
                    if (booking.status === "Cancelled" || payKey === "Refunded") return sum;
                    return sum + rem;
                }, 0),

                paidBookings: bookings.filter((booking) => {
                    const paid = Number(booking.paidAmount || 0);
                    const total =
                        Number(booking.totalAmount) > 0
                            ? Number(booking.totalAmount)
                            : Number(booking.packagePrice || 0);
                    const rem = Number(booking.remainingAmount ?? total - paid);
                    return (
                        normalizePaymentStatusKey(booking.paymentStatus, paid, rem) ===
                        "Fully Paid"
                    );
                }).length,

                advancePaidBookings: bookings.filter((booking) => {
                    const paid = Number(booking.paidAmount || 0);
                    const total =
                        Number(booking.totalAmount) > 0
                            ? Number(booking.totalAmount)
                            : Number(booking.packagePrice || 0);
                    const rem = Number(booking.remainingAmount ?? total - paid);
                    return (
                        normalizePaymentStatusKey(booking.paymentStatus, paid, rem) ===
                        "Partially Paid"
                    );
                }).length,
            });
        } catch (error) {
            console.error(
                "Dashboard data fetch error:",
                error
            );

            setError(
                error.message ===
                    "Admin access required."
                    ? "Admin access required."
                    : error.message ===
                      "Invalid or expired token."
                    ? "Session expired. Please login again."
                    : "Unable to load dashboard data"
            );
        } finally {
            setLoading(false);
        }
    }, []);

    // ================= LOAD DASHBOARD =================

    useEffect(() => {
        Promise.resolve().then(() => {
            fetchDashboardData();
        });
    }, [fetchDashboardData]);

    // ================= LOGOUT =================

    const handleLogout = () => {
        localStorage.removeItem("token");
        localStorage.removeItem("user");

        navigate("/admin/login");
    };

    // ================= RENDER =================

    return (
        <div className="container py-5 admin-dashboard">

            {/* ================= HEADER ================= */}

            <div className="d-flex justify-content-between align-items-center mb-5 dashboard-header">

                <div>
                    <h1 className="fw-bold dashboard-title">
                        Admin Dashboard
                    </h1>

                    <p className="text-muted mb-0 dashboard-welcome">
                        Welcome back,{" "}
                        {user?.name || "Admin"}
                    </p>
                </div>

                <button
                    className="btn btn-outline-danger logout-btn"
                    onClick={handleLogout}
                >
                    Logout
                </button>

            </div>

            {/* ================= ERROR ================= */}

            {error && (
                <div className="alert alert-danger">
                    {error}
                </div>
            )}

            {/* ================= STATISTICS ================= */}

            <div className="row g-4 mb-5">

                {/* Total Bookings */}

                <div className="col-md-6 col-lg-3">

                    <div className="card shadow-sm border-0 h-100 stats-card">

                        <div className="card-body p-4">

                            <div className="d-flex justify-content-between align-items-center">

                                <div>

                                    <p className="text-muted mb-1 stats-label">
                                        Total Bookings
                                    </p>

                                    <h2 className="fw-bold mb-0 stats-number">
                                        {loading
                                            ? "..."
                                            : stats.bookings}
                                    </h2>

                                </div>

                                <span className="stats-icon">
                                    <i className="bi bi-calendar-day-fill"></i>
                                </span>

                            </div>

                        </div>

                    </div>

                </div>

                {/* Pending */}

                <div className="col-md-6 col-lg-3">

                    <div className="card shadow-sm border-0 h-100 stats-card">

                        <div className="card-body p-4">

                            <div className="d-flex justify-content-between align-items-center">

                                <div>

                                    <p className="text-muted mb-1 stats-label">
                                        Pending
                                    </p>

                                    <h2 className="fw-bold mb-0 stats-number">
                                        {loading
                                            ? "..."
                                            : stats.pending}
                                    </h2>

                                </div>

                                <span className="stats-icon">
                                    <i className="bi bi-hourglass-split"></i>
                                </span>

                            </div>

                        </div>

                    </div>

                </div>

                {/* Confirmed */}

                <div className="col-md-6 col-lg-3">

                    <div className="card shadow-sm border-0 h-100 stats-card">

                        <div className="card-body p-4">

                            <div className="d-flex justify-content-between align-items-center">

                                <div>

                                    <p className="text-muted mb-1 stats-label">
                                        Confirmed
                                    </p>

                                    <h2 className="fw-bold mb-0 stats-number">
                                        {loading
                                            ? "..."
                                            : stats.confirmed}
                                    </h2>

                                </div>

                                <span className="stats-icon">
                                    <i className="bi bi-check2"></i>
                                </span>

                            </div>

                        </div>

                    </div>

                </div>

                {/* Completed */}

                <div className="col-md-6 col-lg-3">

                    <div className="card shadow-sm border-0 h-100 stats-card">

                        <div className="card-body p-4">

                            <div className="d-flex justify-content-between align-items-center">

                                <div>

                                    <p className="text-muted mb-1 stats-label">
                                        Completed
                                    </p>

                                    <h2 className="fw-bold mb-0 stats-number">
                                        {loading
                                            ? "..."
                                            : stats.completed}
                                    </h2>

                                </div>

                                <span className="stats-icon">
                                    <i className="bi bi-check-circle-fill"></i>
                                </span>

                            </div>

                        </div>

                    </div>

                </div>

            </div>

            {/* ================= RAZORPAY REVENUE STATS ================= */}

            <div className="row g-4 mb-5">
                <div className="col-md-6 col-lg-3">
                    <div className="card shadow-sm border-0 h-100 stats-card">
                        <div className="card-body p-4">
                            <p className="text-muted mb-1 stats-label">Revenue Collected</p>
                            <h3 className="fw-bold text-success mb-0">
                                {loading ? "..." : formatInr(stats.revenueCollected)}
                            </h3>
                        </div>
                    </div>
                </div>
                <div className="col-md-6 col-lg-3">
                    <div className="card shadow-sm border-0 h-100 stats-card">
                        <div className="card-body p-4">
                            <p className="text-muted mb-1 stats-label">Pending Balance</p>
                            <h3 className="fw-bold text-danger mb-0">
                                {loading ? "..." : formatInr(stats.outstandingBalance)}
                            </h3>
                        </div>
                    </div>
                </div>
                <div className="col-md-6 col-lg-3">
                    <div className="card shadow-sm border-0 h-100 stats-card">
                        <div className="card-body p-4">
                            <p className="text-muted mb-1 stats-label">Fully Paid Bookings</p>
                            <h3 className="fw-bold mb-0">
                                {loading ? "..." : stats.paidBookings}
                            </h3>
                        </div>
                    </div>
                </div>
                <div className="col-md-6 col-lg-3">
                    <div className="card shadow-sm border-0 h-100 stats-card">
                        <div className="card-body p-4">
                            <p className="text-muted mb-1 stats-label">Partially Paid Bookings</p>
                            <h3 className="fw-bold text-info mb-0">
                                {loading ? "..." : stats.advancePaidBookings}
                            </h3>
                        </div>
                    </div>
                </div>
            </div>

            {/* ================= MANAGEMENT CARDS ================= */}

            <div className="row g-4">

                {/* Users */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-people-fill me-2" aria-hidden="true"></i>
                                Users
                            </h5>

                            <p className="text-muted management-description">
                                Manage registered clients and view account activity.
                            </p>

                            <h4 className="fw-bold item-count">
                                {loading ? "..." : stats.users} Registered
                            </h4>

                            <Link
                                to="/admin/users"
                                className="btn btn-dark management-btn"
                            >
                                Manage Users
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Bookings */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-calendar-day-fill me-2" aria-hidden="true"></i>
                                Bookings
                            </h5>

                            <p className="text-muted management-description">
                                Manage client bookings, payment verification, and statuses.
                            </p>

                            <div className="booking-badges">

                                <span className="badge bg-warning text-dark me-2 booking-badge">
                                    Pending:{" "}
                                    {stats.pending}
                                </span>

                                <span className="badge bg-primary booking-badge">
                                    Confirmed:{" "}
                                    {stats.confirmed}
                                </span>

                            </div>

                            <Link
                                to="/admin/bookings"
                                className="btn btn-dark management-btn"
                            >
                                Manage Bookings
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Gallery */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-image me-2" aria-hidden="true"></i>
                                Gallery
                            </h5>

                            <p className="text-muted management-description">
                                Add, organize, and manage studio gallery photos.
                            </p>

                            <h4 className="fw-bold item-count">
                                {loading
                                    ? "..."
                                    : stats.gallery}{" "}
                                Photos
                            </h4>

                            <Link
                                to="/admin/gallery"
                                className="btn btn-dark management-btn"
                            >
                                Manage Gallery
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Packages */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-box2-fill me-2" aria-hidden="true"></i>
                                Packages
                            </h5>

                            <p className="text-muted management-description">
                                Create, update, and manage photography packages.
                            </p>

                            <h4 className="fw-bold item-count">
                                {loading
                                    ? "..."
                                    : stats.packages}{" "}
                                Packages
                            </h4>

                            <Link
                                to="/admin/packages"
                                className="btn btn-dark management-btn"
                            >
                                Manage Packages
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Messages */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-chat-dots me-2" aria-hidden="true"></i>
                                Messages
                            </h5>

                            <p className="text-muted management-description">
                                View client messages and studio enquiries.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-dark me-2 booking-badge">
                                    Total: {loading ? "..." : stats.messages}
                                </span>
                                <span className="badge bg-warning text-dark booking-badge">
                                    New: {loading ? "..." : stats.unreadMessages}
                                </span>
                            </div>

                            <Link
                                to="/admin/messages"
                                className="btn btn-dark management-btn"
                            >
                                View Messages
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Cancelled Bookings */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-x-circle me-2" aria-hidden="true"></i>
                                Cancelled Bookings
                            </h5>

                            <p className="text-muted management-description">
                                Bookings cancelled by clients or studio admin.
                            </p>

                            <h4 className="fw-bold item-count">
                                {loading
                                    ? "..."
                                    : stats.cancelled}{" "}
                                Cancelled
                            </h4>

                            <Link
                                to="/admin/bookings?status=Cancelled"
                                className="btn btn-outline-danger cancelled-btn"
                            >
                                View Bookings
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Advanced Booking Calendar */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-calendar3 me-2" aria-hidden="true"></i>
                                Advanced Booking Calendar
                            </h5>

                            <p className="text-muted management-description">
                                Manage monthly, weekly, daily schedules, blocked dates, and buffer rules.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-primary me-2 booking-badge">
                                    Active: {loading ? "..." : stats.pending + stats.confirmed}
                                </span>
                                <span className="badge bg-light text-dark border booking-badge">
                                    Buffer: {stats.bufferMinutes}m
                                </span>
                            </div>

                            <Link
                                to="/admin/booking-calendar"
                                className="btn btn-dark management-btn"
                            >
                                Manage Calendar
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Customer Reviews */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-star-fill me-2" aria-hidden="true"></i>
                                Customer Reviews
                            </h5>

                            <p className="text-muted management-description">
                                View published client testimonials, ratings summary, and moderation controls.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-dark me-2 booking-badge">
                                    {loading ? "..." : stats.reviewsCount} Reviews
                                </span>
                                <span className="badge bg-warning text-dark booking-badge">
                                    Avg: {stats.averageRating > 0 ? `${stats.averageRating.toFixed(1)} ★` : "0.0 ★"}
                                </span>
                            </div>

                            <Link
                                to="/admin/reviews"
                                className="btn btn-dark management-btn"
                            >
                                Manage Reviews
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Booking Reminders */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-bell-fill me-2" aria-hidden="true"></i>
                                Booking Reminders
                            </h5>

                            <p className="text-muted management-description">
                                Track automated 3-day, 1-day, and event-day schedules in Asia/Kolkata time.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-info text-dark me-2 booking-badge">
                                    Scheduled: {loading ? "..." : stats.remindersScheduled}
                                </span>
                                <span className="badge bg-success booking-badge">
                                    Sent: {loading ? "..." : stats.remindersSent}
                                </span>
                            </div>

                            <Link
                                to="/admin/reminders"
                                className="btn btn-dark management-btn"
                            >
                                Manage Reminders
                            </Link>

                        </div>

                    </div>

                </div>

                {/* WhatsApp Notification Logs */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-whatsapp me-2" aria-hidden="true"></i>
                                WhatsApp Logs
                            </h5>

                            <p className="text-muted management-description">
                                Monitor official Meta Cloud API notifications &amp; delivery statuses.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-dark me-2 booking-badge">
                                    Logs: {loading ? "..." : stats.waLogsCount}
                                </span>
                                <span className={`badge booking-badge ${stats.waConfigured ? "bg-success" : "bg-warning text-dark"}`}>
                                    {stats.waConfigured ? "API Active" : "Needs Setup"}
                                </span>
                            </div>

                            <Link
                                to="/admin/whatsapp"
                                className="btn btn-dark management-btn"
                            >
                                View WhatsApp Logs
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Invoice Management */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-receipt-cutoff me-2" aria-hidden="true"></i>
                                Invoice Management
                            </h5>

                            <p className="text-muted management-description">
                                Inspect verified payment invoices, balances, and download PDF documents.
                            </p>

                            <h4 className="fw-bold item-count">
                                {loading ? "..." : stats.invoicesCount} Invoices
                            </h4>

                            <Link
                                to="/admin/invoices"
                                className="btn btn-dark management-btn"
                            >
                                Manage Invoices
                            </Link>

                        </div>

                    </div>

                </div>

                {/* Email Delivery Monitoring */}

                <div className="col-md-6 col-lg-4">

                    <div className="card shadow-sm border-0 h-100 management-card">

                        <div className="card-body p-4">

                            <h5 className="fw-bold management-title">
                                <i className="bi bi-envelope-check-fill me-2" aria-hidden="true"></i>
                                Email Monitoring
                            </h5>

                            <p className="text-muted management-description">
                                Monitor transactional email attempts, webhook delivery status, and retries.
                            </p>

                            <div className="booking-badges">
                                <span className="badge bg-dark me-2 booking-badge">
                                    Total: {loading ? "..." : stats.emailTotal}
                                </span>
                                <span className="badge bg-danger booking-badge">
                                    Failed: {loading ? "..." : stats.emailFailed}
                                </span>
                            </div>

                            <Link
                                to="/admin/email-monitoring"
                                className="btn btn-dark management-btn"
                            >
                                Monitor Emails
                            </Link>

                        </div>

                    </div>

                </div>

            </div>

        </div>
    );
}

export default Dashboard;