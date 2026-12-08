import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchPublicReviews, resolveImageUrl } from "../../services/api";
import "../../assets/css/Reviews.css";

const PAGE_LIMIT = 9;

const RATING_FILTER_OPTIONS = [
    { label: "All Reviews", value: "All" },
    { label: "5 Stars", value: "5" },
    { label: "4 Stars", value: "4" },
    { label: "3 Stars", value: "3" },
    { label: "2 Stars", value: "2" },
    { label: "1 Star", value: "1" },
];

const getInitials = (name) => {
    const clean = String(name || "Client").trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
};

const formatDate = (dateVal) => {
    if (!dateVal) return "";
    const dt = new Date(dateVal);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

function ClientAvatar({ name, profileImage }) {
    const [failed, setFailed] = useState(false);
    const resolved = profileImage ? resolveImageUrl(profileImage) : "";

    return (
        <div className="luxury-avatar-circle" aria-hidden="true">
            {resolved && !failed ? (
                <img
                    src={resolved}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setFailed(true)}
                />
            ) : (
                <span>{getInitials(name)}</span>
            )}
        </div>
    );
}

function Reviews() {
    const [reviews, setReviews] = useState([]);
    const [summary, setSummary] = useState({
        averageRating: 0,
        totalReviews: 0,
        distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    });
    const [pagination, setPagination] = useState({
        currentPage: 1,
        totalPages: 1,
        totalCount: 0,
        hasMore: false,
    });

    const [ratingFilter, setRatingFilter] = useState("All");
    const [sortBy, setSortBy] = useState("newest");
    const [page, setPage] = useState(1);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadTick, setReloadTick] = useState(0);

    const loadReviews = useCallback(async (signal) => {
        setLoading(true);
        setError("");

        try {
            const data = await fetchPublicReviews(
                {
                    rating: ratingFilter,
                    sort: sortBy,
                    page,
                    limit: PAGE_LIMIT,
                },
                signal
            );

            if (data?.success) {
                setReviews(Array.isArray(data.reviews) ? data.reviews : []);
                if (data.summary) {
                    setSummary({
                        averageRating: Number(data.summary.averageRating || 0),
                        totalReviews: Number(data.summary.totalReviews || 0),
                        distribution: data.summary.distribution || {
                            5: 0,
                            4: 0,
                            3: 0,
                            2: 0,
                            1: 0,
                        },
                    });
                }
                if (data.pagination) {
                    setPagination(data.pagination);
                }
            } else {
                setError(data?.message || "Unable to load customer reviews.");
            }
        } catch (err) {
            if (err.name === "CanceledError" || err.name === "AbortError") return;
            console.error("Load reviews page error:", err);
            setError("Unable to load reviews right now. Please try again.");
        } finally {
            setLoading(false);
        }
    }, [ratingFilter, sortBy, page]);

    useEffect(() => {
        const controller = new AbortController();
        Promise.resolve().then(() => {
            loadReviews(controller.signal);
        });
        return () => controller.abort();
    }, [loadReviews, reloadTick]);

    const handleRatingSelect = (val) => {
        setRatingFilter(val);
        setPage(1);
    };

    const handleSortSelect = (e) => {
        setSortBy(e.target.value);
        setPage(1);
    };

    return (
        <div className="luxury-reviews-section min-vh-100">
            {/* Editorial Studio Header */}
            <section className="luxury-reviews-hero py-5 text-center">
                <div className="container">
                    <p className="luxury-eyebrow mb-2">MAHA CREATIVE PHOTOGRAPHY</p>
                    <h1 className="display-5 fw-bold luxury-serif-heading mb-2">
                        Client Testimonials &amp; Reviews
                    </h1>
                    <p className="text-muted mx-auto mb-0" style={{ maxWidth: "620px" }}>
                        Verified stories and honest ratings from families and couples whose milestones we captured.
                    </p>
                </div>
            </section>

            <section className="container py-5">
                {/* Summary & 5-Star Distribution */}
                <div className="luxury-summary-card p-4 p-md-5 mb-4">
                    <div className="row g-4 align-items-center">
                        <div className="col-md-4 text-center text-md-start">
                            <span className="luxury-eyebrow d-block mb-1">OVERALL RATING</span>
                            <div className="display-3 fw-bold luxury-serif-heading lh-1 mb-2">
                                {summary.totalReviews > 0
                                    ? summary.averageRating.toFixed(1)
                                    : "0.0"}
                            </div>
                            <div className="luxury-star-row fs-5 mb-2" aria-hidden="true">
                                {[1, 2, 3, 4, 5].map((star) => (
                                    <i
                                        key={star}
                                        className={
                                            star <= Math.round(summary.averageRating)
                                                ? "bi bi-star-fill"
                                                : "bi bi-star"
                                        }
                                    ></i>
                                ))}
                            </div>
                            <p className="text-muted small mb-0">
                                Based on <strong>{summary.totalReviews}</strong> verified{" "}
                                {summary.totalReviews === 1 ? "review" : "reviews"}
                            </p>
                        </div>

                        <div className="col-md-8">
                            <div className="d-flex flex-column gap-2">
                                {[5, 4, 3, 2, 1].map((star) => {
                                    const count = Number(summary.distribution?.[star] || 0);
                                    const pct =
                                        summary.totalReviews > 0
                                            ? Math.round((count / summary.totalReviews) * 100)
                                            : 0;
                                    return (
                                        <div
                                            key={star}
                                            className="d-flex align-items-center gap-3 small"
                                        >
                                            <span
                                                className="fw-semibold text-nowrap"
                                                style={{ minWidth: "56px" }}
                                            >
                                                {star} {star === 1 ? "Star" : "Stars"}
                                            </span>
                                            <div className="luxury-dist-bar">
                                                <div
                                                    className="luxury-dist-fill"
                                                    style={{ width: `${pct}%` }}
                                                ></div>
                                            </div>
                                            <span
                                                className="text-muted text-end"
                                                style={{ minWidth: "60px" }}
                                            >
                                                {count} ({pct}%)
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Filter Chips & Sort Controls */}
                <div className="d-flex flex-column flex-lg-row justify-content-between align-items-start align-items-lg-center gap-3 mb-4 pb-3 border-bottom">
                    <div
                        className="d-flex flex-wrap gap-2"
                        role="group"
                        aria-label="Filter reviews by star rating"
                    >
                        {RATING_FILTER_OPTIONS.map((opt) => {
                            const active = ratingFilter === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    className={`luxury-filter-chip ${active ? "is-active" : ""}`}
                                    aria-pressed={active}
                                    onClick={() => handleRatingSelect(opt.value)}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                    </div>

                    <div className="d-flex align-items-center gap-2">
                        <label htmlFor="reviews-sort-select" className="small text-muted text-nowrap">
                            Sort by:
                        </label>
                        <select
                            id="reviews-sort-select"
                            className="form-select form-select-sm"
                            style={{ minWidth: "165px" }}
                            value={sortBy}
                            onChange={handleSortSelect}
                        >
                            <option value="newest">Newest First</option>
                            <option value="oldest">Oldest First</option>
                            <option value="highest">Highest Rated</option>
                            <option value="lowest">Lowest Rated</option>
                        </select>
                    </div>
                </div>

                {/* Loading Skeletons */}
                {loading && (
                    <div className="row g-4" aria-busy="true">
                        {[1, 2, 3, 4, 5, 6].map((idx) => (
                            <div className="col-md-6 col-lg-4" key={idx}>
                                <div className="review-skeleton-card"></div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Error State */}
                {!loading && error && (
                    <div className="text-center py-5">
                        <div className="alert alert-danger d-inline-block px-4 mb-3" role="alert">
                            {error}
                        </div>
                        <div>
                            <button
                                type="button"
                                className="btn btn-outline-dark rounded-pill px-4"
                                onClick={() => setReloadTick((t) => t + 1)}
                            >
                                Retry Loading
                            </button>
                        </div>
                    </div>
                )}

                {/* Empty State */}
                {!loading && !error && reviews.length === 0 && (
                    <div className="text-center py-5">
                        <i
                            className="bi bi-chat-square-quote fs-1 luxury-gold-accent d-block mb-3"
                            aria-hidden="true"
                        ></i>
                        <h2 className="h4 fw-bold luxury-serif-heading mb-2">
                            {ratingFilter === "All"
                                ? "No Customer Reviews Yet"
                                : `No ${ratingFilter}-Star Reviews Found`}
                        </h2>
                        <p className="text-muted mx-auto mb-4" style={{ maxWidth: "460px" }}>
                            {ratingFilter === "All"
                                ? "Client feedback from completed studio sessions will appear here as soon as submitted."
                                : "Try clearing your star rating filter to explore other client stories."}
                        </p>
                        {ratingFilter !== "All" ? (
                            <button
                                type="button"
                                className="btn luxury-btn-gold"
                                onClick={() => handleRatingSelect("All")}
                            >
                                Show All Reviews
                            </button>
                        ) : (
                            <Link to="/my-bookings" className="btn luxury-btn-gold">
                                Go to My Bookings
                            </Link>
                        )}
                    </div>
                )}

                {/* Reviews Listing */}
                {!loading && !error && reviews.length > 0 && (
                    <>
                        <div className="row g-4">
                            {reviews.map((review) => (
                                <div className="col-md-6 col-lg-4" key={review._id}>
                                    <article className="luxury-review-card">
                                        <div>
                                            <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
                                                <div
                                                    className="luxury-star-row"
                                                    aria-label={`${review.rating} out of 5 stars`}
                                                >
                                                    {[1, 2, 3, 4, 5].map((star) => (
                                                        <i
                                                            key={star}
                                                            className={
                                                                star <= review.rating
                                                                    ? "bi bi-star-fill"
                                                                    : "bi bi-star"
                                                            }
                                                            aria-hidden="true"
                                                        ></i>
                                                    ))}
                                                </div>

                                                <span className="luxury-verified-badge">
                                                    <i
                                                        className="bi bi-patch-check-fill"
                                                        aria-hidden="true"
                                                    ></i>
                                                    Verified Customer
                                                </span>
                                            </div>

                                            <div className="luxury-quote-mark" aria-hidden="true">
                                                “
                                            </div>
                                            <p className="luxury-review-quote mb-4">
                                                {review.reviewText}
                                            </p>
                                        </div>

                                        <div className="d-flex align-items-center gap-3 pt-3 border-top">
                                            <ClientAvatar
                                                name={review.customerName}
                                                profileImage={review.profileImage}
                                            />
                                            <div className="min-w-0">
                                                <h2 className="h6 fw-bold mb-0 luxury-serif-heading">
                                                    {review.customerName}
                                                </h2>
                                                <div className="small text-muted">
                                                    <span>{review.eventType}</span>
                                                    {formatDate(review.createdAt) && (
                                                        <span> • {formatDate(review.createdAt)}</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </article>
                                </div>
                            ))}
                        </div>

                        {/* Numbered Pagination */}
                        {pagination.totalPages > 1 && (
                            <nav
                                className="d-flex justify-content-center align-items-center gap-2 mt-5 flex-wrap"
                                aria-label="Reviews pagination"
                            >
                                <button
                                    type="button"
                                    className="btn btn-outline-dark btn-sm rounded-pill px-3"
                                    disabled={pagination.currentPage <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    Previous
                                </button>

                                {Array.from(
                                    { length: pagination.totalPages },
                                    (_, idx) => idx + 1
                                ).map((pageNum) => (
                                    <button
                                        key={pageNum}
                                        type="button"
                                        className={`btn btn-sm rounded-circle ${
                                            pagination.currentPage === pageNum
                                                ? "btn-dark"
                                                : "btn-outline-secondary"
                                        }`}
                                        style={{ width: "34px", height: "34px" }}
                                        aria-current={
                                            pagination.currentPage === pageNum ? "page" : undefined
                                        }
                                        onClick={() => setPage(pageNum)}
                                    >
                                        {pageNum}
                                    </button>
                                ))}

                                <button
                                    type="button"
                                    className="btn btn-outline-dark btn-sm rounded-pill px-3"
                                    disabled={pagination.currentPage >= pagination.totalPages}
                                    onClick={() =>
                                        setPage((p) =>
                                            Math.min(pagination.totalPages, p + 1)
                                        )
                                    }
                                >
                                    Next
                                </button>
                            </nav>
                        )}
                    </>
                )}
            </section>
        </div>
    );
}

export default Reviews;
