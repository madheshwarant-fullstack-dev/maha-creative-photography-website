import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
    fetchPackageById as fetchPackageByIdApi,
    getCachedPackage,
    seedPackageCache,
    getOptimizedImageUrl,
    appendRetryQueryParam,
} from "../../services/api";

const PackageHighlightsList = memo(function PackageHighlightsList({ highlights }) {
    if (!Array.isArray(highlights) || highlights.length === 0) return null;

    return (
        <div className="mb-4">
            <h5 className="fw-bold mb-3">Package Includes</h5>
            <ul className="list-group list-group-flush">
                {highlights.map((item, index) => (
                    <li key={`${index}-${item}`} className="list-group-item px-0">
                        <i className="bi bi-check-circle-fill text-success me-2" aria-hidden="true"></i>
                        {item}
                    </li>
                ))}
            </ul>
        </div>
    );
});

const PackageHeroImage = memo(function PackageHeroImage({ imageUrl, alt }) {
    const imgRef = useRef(null);
    const [imgLoaded, setImgLoaded] = useState(false);
    const [imgError, setImgError] = useState(false);
    const [imgRetryCount, setImgRetryCount] = useState(0);

    const activeSrc = useMemo(() => {
        if (!imageUrl) return "";
        return appendRetryQueryParam(imageUrl, imgRetryCount);
    }, [imageUrl, imgRetryCount]);

    useEffect(() => {
        const node = imgRef.current;
        if (node && node.complete && node.naturalWidth > 0) {
            Promise.resolve().then(() => setImgLoaded(true));
        }
    }, [activeSrc]);

    const handleRetryImage = useCallback(() => {
        setImgError(false);
        setImgLoaded(false);
        setImgRetryCount((c) => c + 1);
    }, []);

    return (
        <div
            className="col-lg-6 bg-light d-flex align-items-stretch justify-content-center p-0 overflow-hidden position-relative"
            style={{
                minHeight: "420px",
                maxHeight: "620px",
                aspectRatio: "5 / 4",
                backgroundColor: "#f1f3f5",
            }}
        >
            {activeSrc && !imgError ? (
                <>
                    {!imgLoaded && (
                        <div
                            className="placeholder-glow position-absolute top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center"
                            style={{ backgroundColor: "#e9ecef", zIndex: 1 }}
                            aria-hidden="true"
                        >
                            <div className="spinner-border spinner-border-sm text-secondary" role="status">
                                <span className="visually-hidden">Loading image...</span>
                            </div>
                        </div>
                    )}

                    <img
                        ref={imgRef}
                        src={activeSrc}
                        alt={alt}
                        loading="eager"
                        fetchPriority="high"
                        decoding="async"
                        onLoad={() => setImgLoaded(true)}
                        onError={() => {
                            setImgError(true);
                            setImgLoaded(true);
                        }}
                        style={{
                            width: "100%",
                            height: "100%",
                            minHeight: "420px",
                            maxHeight: "620px",
                            display: "block",
                            objectFit: "cover",
                            objectPosition: "center 20%",
                            opacity: imgLoaded ? 1 : 0,
                            transition: "opacity 0.2s ease",
                        }}
                    />
                </>
            ) : (
                <div className="d-flex align-items-center justify-content-center bg-light p-4 w-100 h-100">
                    <div className="text-center text-muted">
                        <i className="bi bi-camera" style={{ fontSize: "60px" }} aria-hidden="true"></i>

                        <p className="mt-3 mb-3">
                            {imgError ? "Unable to load package image" : "No Image Available"}
                        </p>

                        {imgError && (
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-danger rounded-pill px-4"
                                onClick={handleRetryImage}
                            >
                                <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                                Retry Image
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
});

function PackageDetailSkeleton() {
    return (
        <section className="py-5">
            <div className="container">
                <div className="placeholder-glow mb-4">
                    <span className="placeholder rounded col-2" style={{ height: "38px" }}></span>
                </div>

                <div className="card shadow-sm border-0 overflow-hidden">
                    <div className="row g-0">
                        <div
                            className="col-lg-6 bg-light d-flex align-items-center justify-content-center"
                            style={{ minHeight: "460px", aspectRatio: "5 / 4" }}
                        >
                            <div className="spinner-border text-secondary" role="status">
                                <span className="visually-hidden">Loading package details...</span>
                            </div>
                        </div>

                        <div className="col-lg-6">
                            <div className="card-body p-4 p-lg-5 placeholder-glow">
                                <span className="placeholder rounded col-3 mb-3 d-block"></span>
                                <span className="placeholder placeholder-lg rounded col-8 mb-3 d-block"></span>
                                <span className="placeholder rounded col-11 mb-2 d-block"></span>
                                <span className="placeholder rounded col-9 mb-4 d-block"></span>
                                <span className="placeholder placeholder-lg rounded col-4 mb-4 d-block"></span>
                                <span className="placeholder rounded col-5 mb-4 d-block"></span>
                                <span className="placeholder rounded col-12 mb-3 d-block" style={{ height: "48px" }}></span>
                                <span className="placeholder rounded col-12 d-block" style={{ height: "38px" }}></span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

const matchesPackageId = (candidate, targetId) => {
    if (!candidate || !targetId) return false;
    return (
        candidate.packageId === targetId ||
        String(candidate._id || "") === String(targetId)
    );
};

function PackageDetailContent({ packageId }) {
    const navigate = useNavigate();
    const location = useLocation();

    const initialPackage = useMemo(() => {
        const navPkg = location.state?.package;
        if (matchesPackageId(navPkg, packageId)) {
            seedPackageCache(navPkg);
            return navPkg;
        }
        return getCachedPackage(packageId);
    }, [location.state, packageId]);

    const [pkg, setPkg] = useState(initialPackage);
    const [loading, setLoading] = useState(!initialPackage);
    const [error, setError] = useState("");
    const [reloadTick, setReloadTick] = useState(0);

    // Fetch only when package isn't already in fresh cache/state, or on explicit retry
    useEffect(() => {
        if (!packageId) return;
        const isExplicitRetry = reloadTick > 0;
        const freshCached = !isExplicitRetry ? (initialPackage || getCachedPackage(packageId)) : null;

        if (freshCached) {
            return;
        }

        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;

            setLoading((prev) => (pkg ? prev : true));
            setError("");

            try {
                const data = await fetchPackageByIdApi(packageId, controller.signal, {
                    force: isExplicitRetry,
                });
                if (!active) return;

                if (data?.success && data.package) {
                    setPkg(data.package);
                } else if (!pkg) {
                    setError(data?.message || "Package not found");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") {
                    return;
                }
                console.error("Package detail error:", err);
                if (!pkg) {
                    setError(
                        err.response?.data?.message ||
                            err.message ||
                            "Unable to load package"
                    );
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [packageId, reloadTick, initialPackage, pkg]);

    // Reuse the w=960 cached WebP asset loaded on /packages instead of triggering a duplicate full download
    const optimizedImageUrl = useMemo(() => {
        if (!pkg) return "";
        const source = pkg.imageUrl || pkg.fullImageUrl || pkg.image;
        if (!source) return "";
        return getOptimizedImageUrl(source, { width: 960, quality: "auto:good" });
    }, [pkg]);

    const formattedPrice = useMemo(() => {
        return Number(pkg?.price || 0).toLocaleString("en-IN");
    }, [pkg?.price]);

    const highlights = useMemo(() => {
        if (!pkg) return [];
        return Array.isArray(pkg.highlights)
            ? pkg.highlights
            : Array.isArray(pkg.features)
            ? pkg.features
            : [];
    }, [pkg]);

    const handleBookNow = useCallback(() => {
        if (!pkg) return;
        navigate(
            `/booking?packageId=${encodeURIComponent(pkg.packageId || pkg._id)}`,
            { state: { selectedPackage: pkg } }
        );
    }, [navigate, pkg]);

    const handleBack = useCallback(() => navigate(-1), [navigate]);
    const handleViewAllPackages = useCallback(() => navigate("/packages"), [navigate]);
    const handleRetry = useCallback(() => setReloadTick((t) => t + 1), []);

    if (loading) {
        return <PackageDetailSkeleton />;
    }

    if (error || !pkg) {
        return (
            <section className="py-5">
                <div className="container">
                    <div className="alert alert-danger text-center" role="alert">
                        {error || "Package not found"}
                    </div>

                    <div className="text-center d-flex justify-content-center gap-2 flex-wrap">
                        <button
                            type="button"
                            className="btn btn-outline-danger"
                            onClick={handleRetry}
                        >
                            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                            Retry
                        </button>
                        <button
                            type="button"
                            className="btn btn-dark"
                            onClick={handleViewAllPackages}
                        >
                            <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
                            Back to Packages
                        </button>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="py-5">
            <div className="container">
                {/* BACK BUTTON */}
                <button
                    type="button"
                    className="btn btn-outline-dark mb-4"
                    onClick={handleBack}
                >
                    <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
                    Back
                </button>

                {/* PACKAGE CARD */}
                <div className="card shadow-sm border-0 overflow-hidden">
                    <div className="row g-0">
                        {/* ================= IMAGE ================= */}
                        <PackageHeroImage
                            key={optimizedImageUrl || "no-img"}
                            imageUrl={optimizedImageUrl}
                            alt={pkg.name}
                        />

                        {/* ================= DETAILS ================= */}
                        <div className="col-lg-6">
                            <div className="card-body p-4 p-lg-5">
                                {/* CATEGORY */}
                                {pkg.category && (
                                    <span className="badge bg-secondary mb-3">
                                        {pkg.category}
                                    </span>
                                )}

                                {/* NAME */}
                                <h1 className="fw-bold mb-3">{pkg.name}</h1>

                                {/* DESCRIPTION */}
                                {pkg.description && (
                                    <p className="text-muted mb-4">{pkg.description}</p>
                                )}

                                {/* PRICE */}
                                <div className="mb-4">
                                    <small className="text-muted d-block">Package Price</small>
                                    <h2 className="fw-bold mb-0">₹{formattedPrice}</h2>
                                </div>

                                {/* DELIVERY */}
                                {pkg.delivery && (
                                    <div className="d-flex align-items-center mb-4">
                                        <i className="bi bi-clock-fill me-2" aria-hidden="true"></i>
                                        <div>
                                            <small className="text-muted d-block">
                                                Album Delivery
                                            </small>
                                            <strong>{pkg.delivery}</strong>
                                        </div>
                                    </div>
                                )}

                                {/* HIGHLIGHTS */}
                                <PackageHighlightsList highlights={highlights} />

                                {/* BOOKING BUTTON */}
                                <button
                                    type="button"
                                    className="btn btn-dark btn-lg w-100 mb-3"
                                    onClick={handleBookNow}
                                >
                                    <i className="bi bi-calendar-check me-2" aria-hidden="true"></i>
                                    Book This Package
                                </button>

                                {/* BACK TO PACKAGES */}
                                <button
                                    type="button"
                                    className="btn btn-outline-dark w-100"
                                    onClick={handleViewAllPackages}
                                >
                                    View All Packages
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

function PackageDetail() {
    const { packageId } = useParams();
    return <PackageDetailContent key={packageId || "missing"} packageId={packageId} />;
}

export default PackageDetail;
