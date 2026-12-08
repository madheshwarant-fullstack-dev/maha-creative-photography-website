import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    fetchEligibleReviewBookings,
    fetchMyReviews,
    submitReviewApi,
} from "../services/api";
import "../assets/css/Reviews.css";

const RATING_LABELS = {
    1: "Poor",
    2: "Fair",
    3: "Good",
    4: "Very Good",
    5: "Excellent",
};

function MyReviewsSection({ preselectedBookingId, onClearPreselected }) {
    const [eligibleBookings, setEligibleBookings] = useState([]);
    const [myReviews, setMyReviews] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // Review form state
    const [activeBooking, setActiveBooking] = useState(null);
    const [rating, setRating] = useState(0);
    const [hoverRating, setHoverRating] = useState(0);
    const [reviewText, setReviewText] = useState("");
    const [formError, setFormError] = useState("");
    const [formSuccess, setFormSuccess] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const formContainerRef = useRef(null);

    let customerName = "Verified Client";
    try {
        const storedUser = localStorage.getItem("user");
        if (storedUser) {
            const parsed = JSON.parse(storedUser);
            if (parsed?.name) customerName = parsed.name;
        }
    } catch {
        // Fallback to default label
    }

    const loadReviewPortal = useCallback(async (signal) => {
        try {
            setLoading(true);
            setError("");
            const [eligibleRes, reviewsRes] = await Promise.all([
                fetchEligibleReviewBookings(signal),
                fetchMyReviews(signal),
            ]);

            if (eligibleRes?.success) {
                setEligibleBookings(
                    Array.isArray(eligibleRes.bookings) ? eligibleRes.bookings : []
                );
            }
            if (reviewsRes?.success) {
                setMyReviews(Array.isArray(reviewsRes.reviews) ? reviewsRes.reviews : []);
            }
        } catch (err) {
            if (err.name === "CanceledError" || err.name === "AbortError") return;
            console.error("Load my reviews error:", err);
            setError(
                err.response?.data?.message ||
                    "Unable to load your reviews and eligible bookings."
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        Promise.resolve().then(() => {
            loadReviewPortal(controller.signal);
        });
        return () => controller.abort();
    }, [loadReviewPortal]);

    const openReviewForm = useCallback((booking) => {
        setActiveBooking(booking);
        setRating(0);
        setHoverRating(0);
        setReviewText("");
        setFormError("");
        setFormSuccess("");
        setTimeout(() => {
            formContainerRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
            });
        }, 40);
    }, []);

    useEffect(() => {
        if (!preselectedBookingId || eligibleBookings.length === 0) return;
        const match = eligibleBookings.find((b) => b._id === preselectedBookingId);
        if (match) {
            Promise.resolve().then(() => {
                openReviewForm(match);
                if (onClearPreselected) onClearPreselected();
            });
        }
    }, [preselectedBookingId, eligibleBookings, openReviewForm, onClearPreselected]);

    const handleSubmitReview = async (e) => {
        e.preventDefault();
        if (!activeBooking || submitting) return;

        setFormError("");
        setFormSuccess("");

        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            setFormError("Please select a star rating from 1 to 5 stars.");
            return;
        }

        const trimmed = reviewText.trim();
        if (!trimmed) {
            setFormError("Please enter your feedback message before submitting.");
            return;
        }
        if (trimmed.length < 10) {
            setFormError("Please write at least 10 characters so your story helps future clients.");
            return;
        }
        if (trimmed.length > 1000) {
            setFormError("Feedback message cannot exceed 1000 characters.");
            return;
        }

        try {
            setSubmitting(true);
            const res = await submitReviewApi({
                bookingId: activeBooking._id,
                rating,
                reviewText: trimmed,
            });

            if (!res?.success || !res.review) {
                throw new Error(res?.message || "Unable to submit review.");
            }

            setMyReviews((prev) => [res.review, ...prev]);
            setEligibleBookings((prev) =>
                prev.filter((b) => b._id !== activeBooking._id)
            );
            setActiveBooking(null);
            setRating(0);
            setReviewText("");
            setFormSuccess(
                res.message ||
                    "Thank you! Your review has been published and is now visible on our Testimonials & Reviews pages."
            );
        } catch (err) {
            setFormError(
                err.response?.data?.message ||
                    err.message ||
                    "Unable to submit your review. Please try again."
            );
        } finally {
            setSubmitting(false);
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

    const displayedRating = hoverRating || rating;

    return (
        <section id="my-reviews" className="mt-5 pt-4 border-top" style={{ scrollMarginTop: "85px" }}>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-2 mb-4">
                <div>
                    <h3 className="fw-bold luxury-serif-heading mb-1">My Reviews</h3>
                    <p className="text-muted mb-0">
                        Share feedback on your completed photography sessions — your published reviews appear immediately on our website.
                    </p>
                </div>
                <div className="d-flex gap-2 flex-wrap">
                    <Link to="/reviews" className="btn btn-outline-secondary btn-sm">
                        View Public Reviews
                    </Link>
                    <button
                        type="button"
                        className="btn btn-outline-dark btn-sm"
                        onClick={() => loadReviewPortal()}
                        disabled={loading}
                    >
                        <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                        Refresh Reviews
                    </button>
                </div>
            </div>

            {formSuccess && (
                <div className="alert alert-success alert-dismissible fade show" role="status">
                    <i className="bi bi-check-circle-fill me-2" aria-hidden="true"></i>
                    {formSuccess}
                    <button
                        type="button"
                        className="btn-close"
                        aria-label="Dismiss success alert"
                        onClick={() => setFormSuccess("")}
                    ></button>
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                </div>
            )}

            {loading ? (
                <div className="row g-3" aria-busy="true">
                    <div className="col-md-6">
                        <div className="review-skeleton-card"></div>
                    </div>
                    <div className="col-md-6">
                        <div className="review-skeleton-card"></div>
                    </div>
                </div>
            ) : (
                <>
                    {/* Review Submission Form (when a completed booking is selected) */}
                    {activeBooking && (
                        <div
                            ref={formContainerRef}
                            className="card border-0 shadow-sm mb-4"
                            style={{
                                borderLeft: "4px solid #c5a059",
                                backgroundColor: "#faf7f2",
                            }}
                        >
                            <div className="card-body p-4">
                                <div className="d-flex justify-content-between align-items-start gap-2 mb-3">
                                    <div>
                                        <span className="luxury-eyebrow d-block mb-1">
                                            Share Your Experience
                                        </span>
                                        <h4 className="fw-bold mb-0 luxury-serif-heading">
                                            Write a Review
                                        </h4>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn-close"
                                        aria-label="Cancel review form"
                                        onClick={() => {
                                            setActiveBooking(null);
                                            setFormError("");
                                        }}
                                    ></button>
                                </div>

                                {formError && (
                                    <div className="alert alert-danger py-2 small" role="alert">
                                        <i
                                            className="bi bi-exclamation-triangle-fill me-2"
                                            aria-hidden="true"
                                        ></i>
                                        {formError}
                                    </div>
                                )}

                                <form onSubmit={handleSubmitReview} noValidate>
                                    <div className="row g-3 mb-3 small">
                                        <div className="col-md-4">
                                            <span className="text-muted d-block">Customer Name</span>
                                            <strong>{customerName}</strong>
                                        </div>
                                        <div className="col-md-4">
                                            <span className="text-muted d-block">
                                                Photography Event Type
                                            </span>
                                            <strong>{activeBooking.eventType}</strong>
                                        </div>
                                        <div className="col-md-4">
                                            <span className="text-muted d-block">
                                                Booking Reference
                                            </span>
                                            <strong>
                                                {activeBooking.packageName || "Photography Session"} (
                                                {formatDate(activeBooking.eventDate)})
                                            </strong>
                                        </div>
                                    </div>

                                    <fieldset className="star-rating-fieldset mb-3">
                                        <legend className="form-label fw-semibold small mb-2 float-none w-auto px-1">
                                            Star Rating <span className="text-danger">*</span>
                                        </legend>
                                        <div className="d-flex align-items-center gap-3 flex-wrap">
                                            <div
                                                className="star-rating-group"
                                                role="radiogroup"
                                                aria-label="Select rating from 1 to 5 stars"
                                            >
                                                {[1, 2, 3, 4, 5].map((star) => (
                                                    <button
                                                        key={star}
                                                        type="button"
                                                        role="radio"
                                                        aria-checked={rating === star}
                                                        aria-label={`${star} ${
                                                            star === 1 ? "Star" : "Stars"
                                                        } - ${RATING_LABELS[star]}`}
                                                        className={`star-rating-btn ${
                                                            star <= displayedRating ? "is-filled" : ""
                                                        }`}
                                                        onMouseEnter={() => setHoverRating(star)}
                                                        onMouseLeave={() => setHoverRating(0)}
                                                        onClick={() => {
                                                            setRating(star);
                                                            if (formError) setFormError("");
                                                        }}
                                                    >
                                                        <i
                                                            className={
                                                                star <= displayedRating
                                                                    ? "bi bi-star-fill"
                                                                    : "bi bi-star"
                                                            }
                                                            aria-hidden="true"
                                                        ></i>
                                                    </button>
                                                ))}
                                            </div>
                                            {displayedRating > 0 && (
                                                <span className="badge bg-dark">
                                                    {displayedRating} / 5 — {RATING_LABELS[displayedRating]}
                                                </span>
                                            )}
                                        </div>
                                    </fieldset>

                                    <div className="mb-3">
                                        <label
                                            htmlFor="client-review-feedback"
                                            className="form-label fw-semibold small"
                                        >
                                            Your Feedback &amp; Review{" "}
                                            <span className="text-danger">*</span>
                                        </label>
                                        <textarea
                                            id="client-review-feedback"
                                            rows="4"
                                            className="form-control"
                                            placeholder="Tell us about your photography session, lighting, album quality, and studio experience (10–1000 characters)..."
                                            value={reviewText}
                                            minLength={10}
                                            maxLength={1000}
                                            onChange={(e) => {
                                                setReviewText(e.target.value);
                                                if (formError) setFormError("");
                                            }}
                                            required
                                        ></textarea>
                                        <div className="d-flex justify-content-between form-text small">
                                            <span>Minimum 10 characters</span>
                                            <span>{reviewText.trim().length} / 1000</span>
                                        </div>
                                    </div>

                                    <div className="d-flex flex-wrap gap-2">
                                        <button
                                            type="submit"
                                            className="btn luxury-btn-gold"
                                            disabled={submitting}
                                        >
                                            {submitting ? "Submitting Review..." : "Submit Review"}
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-outline-secondary rounded-pill px-4"
                                            disabled={submitting}
                                            onClick={() => {
                                                setActiveBooking(null);
                                                setFormError("");
                                            }}
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    )}

                    {/* Eligible Completed Bookings */}
                    <div className="mb-4">
                        <h5 className="fw-bold mb-3">
                            Eligible Completed Bookings ({eligibleBookings.length})
                        </h5>

                        {eligibleBookings.length === 0 ? (
                            <div className="alert alert-light border text-muted mb-0">
                                {myReviews.length > 0
                                    ? "All of your completed photography bookings have already been reviewed."
                                    : "You can submit a review once one of your bookings is marked as Completed."}
                            </div>
                        ) : (
                            <div className="row g-3">
                                {eligibleBookings.map((booking) => (
                                    <div className="col-md-6" key={booking._id}>
                                        <div className="card border shadow-sm h-100">
                                            <div className="card-body d-flex flex-column justify-content-between gap-2 p-3">
                                                <div>
                                                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                        <strong className="fs-6">
                                                            {booking.packageName || booking.eventType}
                                                        </strong>
                                                        <span className="badge bg-primary">
                                                            Completed
                                                        </span>
                                                    </div>
                                                    <div className="small text-muted">
                                                        <div>Event: {booking.eventType}</div>
                                                        <div>
                                                            Date: {formatDate(booking.eventDate)}
                                                            {booking.location
                                                                ? ` • ${booking.location}`
                                                                : ""}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-dark btn-sm rounded-pill px-3"
                                                        onClick={() => openReviewForm(booking)}
                                                    >
                                                        <i
                                                            className="bi bi-pencil-square me-1"
                                                            aria-hidden="true"
                                                        ></i>
                                                        Write a Review
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Previously Submitted Reviews */}
                    <div>
                        <h5 className="fw-bold mb-3">
                            Submitted Reviews ({myReviews.length})
                        </h5>

                        {myReviews.length === 0 ? (
                            <p className="text-muted small mb-0">
                                You have not submitted any reviews yet.
                            </p>
                        ) : (
                            <div className="row g-3">
                                {myReviews.map((review) => {
                                    const bookingInfo =
                                        review.bookingId && typeof review.bookingId === "object"
                                            ? review.bookingId
                                            : null;
                                    return (
                                        <div className="col-md-6" key={review._id}>
                                            <div className="luxury-review-card p-3">
                                                <div>
                                                    <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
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
                                                        <span className="badge bg-success">
                                                            <i className="bi bi-globe2 me-1" aria-hidden="true"></i>
                                                            Published
                                                        </span>
                                                    </div>

                                                    <p className="luxury-review-quote mb-2">
                                                        “{review.reviewText}”
                                                    </p>
                                                </div>

                                                <div className="small text-muted pt-2 border-top">
                                                    <div>
                                                        <strong>Event:</strong>{" "}
                                                        {review.eventType || bookingInfo?.eventType}
                                                        {(review.packageName ||
                                                            bookingInfo?.packageName) &&
                                                            ` • ${
                                                                review.packageName ||
                                                                bookingInfo?.packageName
                                                            }`}
                                                    </div>
                                                    <div>
                                                        <strong>Session Date:</strong>{" "}
                                                        {formatDate(
                                                            review.eventDate || bookingInfo?.eventDate
                                                        )}{" "}
                                                        • <strong>Reviewed:</strong>{" "}
                                                        {formatDate(review.createdAt)}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </>
            )}
        </section>
    );
}

export default MyReviewsSection;
