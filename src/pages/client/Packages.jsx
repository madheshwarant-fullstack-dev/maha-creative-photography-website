import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    fetchPackages as fetchPackagesApi,
    getOptimizedImageUrl,
    appendRetryQueryParam,
} from "../../services/api";

function PackageImage({ image, alt, eager = false, highPriority = false }) {
    const baseImageUrl = getOptimizedImageUrl(image, { width: 960 });
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState(false);
    const [retryCount, setRetryCount] = useState(0);
    const imgRef = useRef(null);

    const activeUrl = useMemo(
        () => (baseImageUrl ? appendRetryQueryParam(baseImageUrl, retryCount) : ""),
        [baseImageUrl, retryCount]
    );

    useEffect(() => {
        let active = true;
        Promise.resolve().then(() => {
            if (!active) return;
            if (!activeUrl) {
                setError(true);
                setLoaded(true);
                return;
            }
            setError(false);
            const node = imgRef.current;
            if (node && node.complete && node.naturalWidth > 0) {
                setLoaded(true);
            } else {
                setLoaded(false);
            }
        });
        return () => {
            active = false;
        };
    }, [activeUrl]);

    if (!activeUrl || error) {
        return (
            <div
                style={{
                    width: "100%",
                    aspectRatio: "5 / 4",
                    backgroundColor: "#f8f9fa",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    padding: "16px",
                    color: "#6c757d",
                    borderBottom: "1px solid #eef0f3",
                }}
            >
                <i className="bi bi-image mb-2" style={{ fontSize: "2rem" }} aria-hidden="true"></i>
                <p className="small mb-2">
                    {!activeUrl ? "No image available" : "Package image failed to load"}
                </p>
                {activeUrl && (
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-danger rounded-pill px-3"
                        onClick={() => {
                            setError(false);
                            setLoaded(false);
                            setRetryCount((c) => c + 1);
                        }}
                    >
                        <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                        Retry
                    </button>
                )}
            </div>
        );
    }

    return (
        <div
            style={{
                width: "100%",
                aspectRatio: "5 / 4",
                overflow: "hidden",
                backgroundColor: "#f1f3f5",
                position: "relative",
                borderBottom: "1px solid #eef0f3",
            }}
        >
            {!loaded && (
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: "#f1f3f5",
                        zIndex: 1,
                    }}
                >
                    <div className="spinner-border spinner-border-sm text-secondary" role="status">
                        <span className="visually-hidden">Loading...</span>
                    </div>
                </div>
            )}

            <img
                ref={imgRef}
                src={activeUrl}
                alt={alt}
                loading={eager ? "eager" : "lazy"}
                fetchPriority={highPriority ? "high" : undefined}
                decoding="async"
                onLoad={() => setLoaded(true)}
                onError={() => {
                    setError(true);
                    setLoaded(true);
                }}
                style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    objectPosition: "center 20%",
                    display: "block",
                    opacity: loaded ? 1 : 0,
                    transition: "opacity 0.25s ease",
                }}
            />
        </div>
    );
}

function Packages() {
    const navigate = useNavigate();

    const [packages, setPackages] = useState([]);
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
                const data = await fetchPackagesApi(controller.signal);
                if (!active) return;

                if (data?.success && Array.isArray(data.packages)) {
                    setPackages(data.packages);
                } else {
                    setError(data?.message || "Unable to load packages");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") {
                    return;
                }
                console.error("Fetch packages error:", err);
                const isTimeout = err.code === "ECONNABORTED";
                setError(
                    isTimeout
                        ? "Connection timed out while loading packages. Please try again."
                        : "Unable to load packages. Please try again."
                );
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
    }, [reloadTick]);

    const formatPrice = (price) => {
        return Number(price || 0).toLocaleString("en-IN");
    };

    return (
        <section className="py-5">
            <div className="container">
                {/* HEADER */}
                <div className="text-center mb-5">
                    <h2 className="fw-bold">Our Packages</h2>

                    <p className="text-muted">
                        Choose the perfect photography package for your special moments.
                    </p>
                </div>

                {/* LOADING */}
                {loading && (
                    <div className="row g-4">
                        {[1, 2, 3].map((item) => (
                            <div className="col-md-6 col-lg-4" key={item}>
                                <div className="card h-100 shadow-sm overflow-hidden">
                                    <div
                                        style={{
                                            width: "100%",
                                            aspectRatio: "5 / 4",
                                            background: "#f1f3f5",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                        }}
                                    >
                                        <div className="spinner-border" role="status">
                                            <span className="visually-hidden">Loading...</span>
                                        </div>
                                    </div>

                                    <div className="card-body">
                                        <div className="placeholder-glow">
                                            <span className="placeholder col-7"></span>
                                            <span className="placeholder col-5"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* ERROR */}
                {!loading && error && (
                    <div className="text-center py-4">
                        <div className="alert alert-danger d-inline-block px-4 mb-3">
                            {error}
                        </div>
                        <div>
                            <button
                                type="button"
                                className="btn btn-outline-danger rounded-pill px-4"
                                onClick={() => setReloadTick((t) => t + 1)}
                            >
                                <i className="bi bi-arrow-clockwise me-1"></i> Retry Loading
                            </button>
                        </div>
                    </div>
                )}

                {/* NO PACKAGES */}
                {!loading && !error && packages.length === 0 && (
                    <div className="text-center py-5">
                        <h5>No packages available</h5>

                        <p className="text-muted">
                            Photography packages will appear here.
                        </p>
                    </div>
                )}

                {/* PACKAGES */}
                {!loading && !error && packages.length > 0 && (
                    <div className="row g-4">
                        {packages.map((pkg, index) => (
                            <div className="col-md-6 col-lg-4" key={pkg._id || pkg.packageId}>
                                <div className="card h-100 shadow-sm border-0 overflow-hidden">
                                    {/* IMAGE */}
                                    <PackageImage
                                        image={pkg.imageUrl || pkg.image}
                                        alt={pkg.name}
                                        eager={index < 3}
                                        highPriority={index === 0}
                                    />

                                    {/* BODY */}
                                    <div className="card-body p-4">
                                        <span className="badge bg-secondary mb-2">
                                            {pkg.category}
                                        </span>

                                        <h4 className="fw-bold">{pkg.name}</h4>

                                        <h3 className="fw-bold">
                                            ₹{formatPrice(pkg.price)}
                                        </h3>

                                        {pkg.delivery && (
                                            <p className="text-muted mb-2">
                                                <i className="bi bi-clock me-2"></i>
                                                {pkg.delivery}
                                            </p>
                                        )}

                                        {pkg.description && (
                                            <p className="text-muted">{pkg.description}</p>
                                        )}

                                        {pkg.highlights && pkg.highlights.length > 0 && (
                                            <ul className="small ps-3">
                                                {pkg.highlights.map((item, idx) => (
                                                    <li key={idx} className="mb-1">
                                                        {item}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>

                                    {/* BUTTON */}
                                    <div className="card-footer bg-white border-0 p-4 pt-0">
                                        <button
                                            className="btn btn-dark w-100"
                                            onClick={() =>
                                                navigate(`/package/${pkg.packageId || pkg._id}`, {
                                                    state: { package: pkg },
                                                })
                                            }
                                        >
                                            View Package
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}

export default Packages;
