import React, { useCallback, useEffect, useRef, useState } from "react";
import { fetchAdminReviews, deleteReviewApi } from "../services/api";

function AdminReviewsSection() {
    const [reviews, setReviews] = useState([]);
    const [stats, setStats] = useState({
        totalReviews: 0,
        averageRating: 0,
        distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    });

    const [ratingFilter, setRatingFilter] = useState("All");
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");

    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);
    const [error, setError] = useState("");
    const [reloadTick, setReloadTick] = useState(0);

    // Accessible centered delete confirmation <dialog>
    const deleteDialogRef = useRef(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);

    // Non-blocking toast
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

    // Debounce search input cleanly
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchQuery.trim());
        }, 280);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    // Fetch published reviews & summary stats for monitoring
    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;

            setLoading(true);
            setError("");

            try {
                const data = await fetchAdminReviews(
                    {
                        rating: ratingFilter,
                        search: debouncedSearch,
                    },
                    controller.signal
                );
                if (!active) return;

                if (data?.success) {
                    setReviews(Array.isArray(data.reviews) ? data.reviews : []);
                    if (data.stats) setStats(data.stats);
                } else {
                    setError(data?.message || "Unable to load customer reviews.");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") {
                    return;
                }
                console.error("Admin fetch reviews error:", err);
                setError(
                    err.response?.data?.message || "Unable to load customer reviews."
                );
            } finally {
                if (active) setLoading(false);
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [ratingFilter, debouncedSearch, reloadTick]);

    const openDeleteDialog = (review) => {
        setDeleteTarget(review);
        if (deleteDialogRef.current && !deleteDialogRef.current.open) {
            deleteDialogRef.current.showModal();
        }
    };

    const closeDeleteDialog = () => {
        if (deleteDialogRef.current?.open) {
            deleteDialogRef.current.close();
        }
        setDeleteTarget(null);
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        const targetId = deleteTarget._id;
        try {
            setDeleting(true);
            setBusyId(targetId);
            const res = await deleteReviewApi(targetId);
            if (!res?.success) {
                throw new Error(res?.message || "Failed to delete review.");
            }

            setReviews((prev) => prev.filter((item) => item._id !== targetId));
            if (res.stats) setStats(res.stats);

            showToast("success", "Customer review deleted.");
            closeDeleteDialog();
        } catch (err) {
            showToast(
                "danger",
                err.response?.data?.message || err.message || "Unable to delete review."
            );
        } finally {
            setDeleting(false);
            setBusyId(null);
        }
    };

    const formatDate = (dateVal) => {
        if (!dateVal) return "-";
        const dt = new Date(dateVal);
        if (Number.isNaN(dt.getTime())) return "-";
        return dt.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
    };

    return (
        <section
            id="admin-customer-reviews"
            className="mt-5"
            aria-label="Customer Reviews Management"
        >
            {toast.show && (
                <div
                    className="position-fixed bottom-0 end-0 p-3"
                    style={{ zIndex: 1080 }}
                    role="status"
                    aria-live="polite"
                >
                    <div
                        className={`toast show align-items-center text-white border-0 shadow bg-${
                            toast.type === "danger" ? "danger" : "success"
                        }`}
                    >
                        <div className="d-flex">
                            <div className="toast-body fw-semibold">{toast.text}</div>
                            <button
                                type="button"
                                className="btn-close btn-close-white me-2 m-auto"
                                aria-label="Close notification"
                                onClick={() => setToast((prev) => ({ ...prev, show: false }))}
                            ></button>
                        </div>
                    </div>
                </div>
            )}

            <div className="card shadow-sm border-0">
                <div className="card-body p-4">
                    {/* Header */}
                    <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4 pb-3 border-bottom">
                        <div>
                            <h3 className="fw-bold mb-1">
                                <i className="bi bi-star-fill text-warning me-2" aria-hidden="true"></i>
                                Customer Reviews
                            </h3>
                            <p className="text-muted small mb-0">
                                Monitor customer testimonials published from completed bookings, search feedback, filter by star rating, or remove inappropriate reviews.
                            </p>
                        </div>
                        <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm"
                            disabled={loading}
                            onClick={() => setReloadTick((t) => t + 1)}
                        >
                            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                            Refresh Reviews
                        </button>
                    </div>

                    {/* Monitoring Statistics */}
                    <div className="row g-3 mb-4">
                        <div className="col-6 col-md-3">
                            <div className="card w-100 h-100 border-0 bg-light shadow-sm">
                                <div className="card-body p-3">
                                    <span className="small text-muted fw-semibold d-block mb-1">
                                        Total Published Reviews
                                    </span>
                                    <h4 className="fw-bold mb-0">{stats.totalReviews}</h4>
                                </div>
                            </div>
                        </div>

                        <div className="col-6 col-md-3">
                            <div className="card w-100 h-100 border-0 bg-light shadow-sm">
                                <div className="card-body p-3">
                                    <span className="small text-muted fw-semibold d-block mb-1">
                                        Average Rating
                                    </span>
                                    <h4 className="fw-bold mb-0">
                                        {stats.averageRating > 0
                                            ? `${stats.averageRating.toFixed(1)} ★`
                                            : "0.0 ★"}
                                    </h4>
                                </div>
                            </div>
                        </div>

                        <div className="col-6 col-md-3">
                            <div className="card w-100 h-100 border-0 bg-light shadow-sm">
                                <div className="card-body p-3">
                                    <span className="small text-muted fw-semibold d-block mb-1">
                                        5-Star Reviews
                                    </span>
                                    <h4 className="fw-bold mb-0">
                                        {Number(stats.distribution?.[5] || 0)}
                                    </h4>
                                </div>
                            </div>
                        </div>

                        <div className="col-6 col-md-3">
                            <div className="card w-100 h-100 border-0 bg-light shadow-sm">
                                <div className="card-body p-3">
                                    <span className="small text-muted fw-semibold d-block mb-1">
                                        4-Star Reviews
                                    </span>
                                    <h4 className="fw-bold mb-0">
                                        {Number(stats.distribution?.[4] || 0)}
                                    </h4>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Search & Rating Filters */}
                    <div className="row g-2 align-items-center mb-4">
                        <div className="col-md-7">
                            <div className="input-group input-group-sm">
                                <span className="input-group-text bg-white">
                                    <i className="bi bi-search" aria-hidden="true"></i>
                                </span>
                                <input
                                    type="search"
                                    className="form-control"
                                    aria-label="Search reviews by customer name or feedback"
                                    placeholder="Search by customer name, event type, package, or feedback..."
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

                        <div className="col-md-5">
                            <select
                                className="form-select form-select-sm"
                                aria-label="Filter reviews by rating"
                                value={ratingFilter}
                                onChange={(e) => setRatingFilter(e.target.value)}
                            >
                                <option value="All">All Star Ratings</option>
                                <option value="5">5 Stars</option>
                                <option value="4">4 Stars</option>
                                <option value="3">3 Stars</option>
                                <option value="2">2 Stars</option>
                                <option value="1">1 Star</option>
                            </select>
                        </div>
                    </div>

                    {error && (
                        <div className="alert alert-danger" role="alert">
                            {error}
                        </div>
                    )}

                    {/* Reviews List */}
                    {loading ? (
                        <div className="text-center py-4 text-muted">
                            <div className="spinner-border spinner-border-sm me-2" role="status"></div>
                            Loading customer reviews...
                        </div>
                    ) : reviews.length === 0 ? (
                        <div className="alert alert-light border text-center py-4 mb-0">
                            No customer reviews match the selected filters.
                        </div>
                    ) : (
                        <div className="d-flex flex-column gap-3">
                            {reviews.map((review) => {
                                const bookingInfo =
                                    review.bookingId && typeof review.bookingId === "object"
                                        ? review.bookingId
                                        : null;
                                const userInfo =
                                    review.userId && typeof review.userId === "object"
                                        ? review.userId
                                        : null;
                                const isRowBusy = busyId === review._id;

                                return (
                                    <div key={review._id} className="card border shadow-sm">
                                        <div className="card-body p-3">
                                            <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
                                                <div>
                                                    <h6 className="fw-bold mb-0">
                                                        {review.customerName}
                                                    </h6>
                                                    <small className="text-muted">
                                                        {userInfo?.email || "Verified Customer"}
                                                        {userInfo?.phone ? ` • ${userInfo.phone}` : ""}
                                                        {" • Published "}
                                                        {formatDate(review.createdAt)}
                                                    </small>
                                                </div>

                                                <div className="d-flex align-items-center gap-2">
                                                    <span className="text-warning fw-bold">
                                                        {"★".repeat(review.rating)}
                                                        {"☆".repeat(5 - review.rating)}
                                                    </span>
                                                    <span className="badge bg-success">
                                                        Published
                                                    </span>
                                                </div>
                                            </div>

                                            <p className="mb-3">{review.reviewText}</p>

                                            <div className="bg-light rounded p-2 small text-muted mb-3">
                                                <strong>Booking Reference:</strong>{" "}
                                                {review.eventType || bookingInfo?.eventType}
                                                {(review.packageName || bookingInfo?.packageName) &&
                                                    ` • Package: ${
                                                        review.packageName ||
                                                        bookingInfo?.packageName
                                                    }`}
                                                {(review.eventDate || bookingInfo?.eventDate) &&
                                                    ` • Event Date: ${formatDate(
                                                        review.eventDate || bookingInfo?.eventDate
                                                    )}`}
                                                {bookingInfo?.location &&
                                                    ` • ${bookingInfo.location}`}
                                            </div>

                                            <div className="d-flex justify-content-end pt-2 border-top">
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-danger btn-sm"
                                                    disabled={isRowBusy}
                                                    onClick={() => openDeleteDialog(review)}
                                                >
                                                    <i
                                                        className="bi bi-trash me-1"
                                                        aria-hidden="true"
                                                    ></i>
                                                    Delete Review
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* Delete Confirmation Modal */}
            <dialog
                ref={deleteDialogRef}
                closedby="any"
                className="admin-booking-dialog"
                aria-labelledby="delete-review-modal-title"
                onClose={() => setDeleteTarget(null)}
            >
                {deleteTarget && (
                    <div className="p-4">
                        <h2 id="delete-review-modal-title" className="h5 fw-bold mb-2">
                            Delete Customer Review?
                        </h2>
                        <p className="text-muted small mb-4">
                            Permanently delete this {deleteTarget.rating}-star review by{" "}
                            <strong>{deleteTarget.customerName}</strong>? Public ratings and averages will update immediately.
                        </p>
                        <div className="d-flex flex-wrap justify-content-end gap-2">
                            <button
                                type="button"
                                className="btn btn-outline-secondary"
                                onClick={closeDeleteDialog}
                                disabled={deleting}
                                autoFocus
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="btn btn-danger"
                                onClick={handleConfirmDelete}
                                disabled={deleting}
                            >
                                {deleting ? "Deleting..." : "Delete Review"}
                            </button>
                        </div>
                    </div>
                )}
            </dialog>
        </section>
    );
}

export default AdminReviewsSection;
