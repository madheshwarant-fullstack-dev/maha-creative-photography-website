import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchPublicReviews, resolveImageUrl } from "../services/api";
import "../assets/css/Reviews.css";

const HOMEPAGE_REVIEW_LIMIT = 3;

const getInitials = (name) => {
    const clean = String(name || "Client").trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
};

const formatReviewDate = (dateVal) => {
    if (!dateVal) return "";
    const dt = new Date(dateVal);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

function ReviewAvatar({ name, profileImage }) {
    const [imgFailed, setImgFailed] = useState(false);
    const resolvedSrc = profileImage ? resolveImageUrl(profileImage) : "";

    return (
        <div className="luxury-avatar-circle" aria-hidden="true">
            {resolvedSrc && !imgFailed ? (
                <img
                    src={resolvedSrc}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setImgFailed(true)}
                />
            ) : (
                <span>{getInitials(name)}</span>
            )}
        </div>
    );
}

function Testimonials() {
    const [reviews, setReviews] = useState([]);
    const [summary, setSummary] = useState({
        averageRating: 0,
        totalReviews: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadTick, setReloadTick] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;

            setLoading(true);
            setError("");

            try {
                const data = await fetchPublicReviews(
                    { page: 1, limit: HOMEPAGE_REVIEW_LIMIT, sort: "newest" },
                    controller.signal
                );
                if (!active) return;

                if (data?.success) {
                    const list = Array.isArray(data.reviews)
                        ? data.reviews.slice(0, HOMEPAGE_REVIEW_LIMIT)
                        : [];
                    setReviews(list);
                    if (data.summary) {
                        setSummary({
                            averageRating: Number(data.summary.averageRating || 0),
                            totalReviews: Number(data.summary.totalReviews || 0),
                        });
                    }
                } else {
                    setError(data?.message || "Unable to load client testimonials.");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") {
                    return;
                }
                console.error("Homepage testimonials fetch error:", err);
                setError("Unable to load testimonials right now.");
            } finally {
                if (active) setLoading(false);
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [reloadTick]);

    return (
        <section className="luxury-reviews-section py-5" aria-label="Client Testimonials">
            <div className="container py-4">
                {/* Section Header */}
                <div className="text-center mb-4">
                    <p className="luxury-eyebrow mb-2">CLIENT EXPERIENCES</p>
                    <h2 className="display-5 fw-bold luxury-serif-heading mb-2">
                        What Our Clients Say
                    </h2>
                    <p className="text-muted mx-auto mb-3" style={{ maxWidth: "600px" }}>
                        Real Stories and Experiences from Our Happy Clients
                    </p>

                    {!loading && summary.totalReviews > 0 && (
                        <div className="luxury-summary-pill">
                            <span className="luxury-star-row" aria-hidden="true">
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
                            </span>
                            <span className="fw-bold">
                                {summary.averageRating.toFixed(1)} / 5.0
                            </span>
                            <span className="text-muted small">
                                Based on {summary.totalReviews} verified{" "}
                                {summary.totalReviews === 1 ? "review" : "reviews"}
                            </span>
                        </div>
                    )}
                </div>

                {/* Loading State */}
                {loading && (
                    <div className="row g-4" aria-busy="true">
                        {[1, 2, 3].map((idx) => (
                            <div className="col-12 col-md-6 col-lg-4" key={idx}>
                                <div className="review-skeleton-card"></div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Error State */}
                {!loading && error && (
                    <div className="text-center py-4">
                        <p className="text-muted mb-3">{error}</p>
                        <button
                            type="button"
                            className="btn btn-outline-dark rounded-pill px-4"
                            onClick={() => setReloadTick((t) => t + 1)}
                        >
                            Retry Testimonials
                        </button>
                    </div>
                )}

                {/* Empty Published Reviews State */}
                {!loading && !error && reviews.length === 0 && (
                    <div className="text-center py-4">
                        <div
                            className="luxury-review-card mx-auto text-center"
                            style={{ maxWidth: "560px" }}
                        >
                            <p className="mb-2 fw-semibold">
                                Be the first client to share your photography story with Maha Creative Photography.
                            </p>
                            <p className="text-muted small mb-0">
                                Customers with completed sessions can publish a verified review from their My Bookings portal.
                            </p>
                        </div>
                    </div>
                )}

                {/* Exactly 3 Most Recent Published Review Cards */}
                {!loading && !error && reviews.length > 0 && (
                    <div className="row g-4 justify-content-center">
                        {reviews.map((review) => (
                            <div className="col-12 col-md-6 col-lg-4" key={review._id}>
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
                                        <ReviewAvatar
                                            name={review.customerName}
                                            profileImage={review.profileImage}
                                        />
                                        <div className="min-w-0">
                                            <h3 className="h6 fw-bold mb-0 luxury-serif-heading">
                                                {review.customerName}
                                            </h3>
                                            <div className="small text-muted">
                                                {review.eventType}
                                                {formatReviewDate(review.createdAt)
                                                    ? ` • ${formatReviewDate(review.createdAt)}`
                                                    : ""}
                                            </div>
                                        </div>
                                    </div>
                                </article>
                            </div>
                        ))}
                    </div>
                )}

                {/* Existing View All Reviews CTA */}
                <div className="text-center mt-4 pt-2">
                    <Link to="/reviews" className="btn luxury-btn-gold">
                        View All Reviews
                        <i className="bi bi-arrow-right ms-2" aria-hidden="true"></i>
                    </Link>
                </div>
            </div>
        </section>
    );
}

export default Testimonials;
