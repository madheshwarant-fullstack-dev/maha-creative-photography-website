import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import {
    fetchGalleryPhotos,
    fetchGalleryFilters,
    recordGalleryPhotoView,
    getOptimizedImageUrl,
    appendRetryQueryParam,
} from "../../services/api";
import "../../assets/css/Gallery.css";

const PAGE_LIMIT = 12;

const POPULARITY_LABELS = {
    popular: "Most Popular",
    featured: "Featured Photos",
    recent: "Recently Added",
};

const SORT_LABELS = {
    newest: "Newest First",
    oldest: "Oldest First",
    popular: "Most Popular",
    az: "Alphabetical (A–Z)",
};

const QUICK_SEARCH_KEYWORDS = [
    "Wedding",
    "Pre-Wedding",
    "Engagement",
    "Baby Shower",
    "Model Shoot",
    "Birthday",
    "Couple Shoot",
    "Maternity Shoot",
    "Reception",
    "Outdoor Wedding",
];

function GalleryCardImage({ src, alt, eager, highPriority }) {
    const [loaded, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [retryCount, setRetryCount] = useState(0);
    const imgRef = useRef(null);

    const activeSrc = useMemo(
        () => (src ? appendRetryQueryParam(src, retryCount) : ""),
        [src, retryCount]
    );

    useEffect(() => {
        let active = true;
        Promise.resolve().then(() => {
            if (!active) return;
            if (!activeSrc) {
                setFailed(true);
                setLoaded(true);
                return;
            }
            setFailed(false);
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
    }, [activeSrc]);

    const handleRetryImage = (e) => {
        e.stopPropagation();
        setFailed(false);
        setLoaded(false);
        setRetryCount((c) => c + 1);
    };

    return (
        <div
            className={`gallery-photo-media ${loaded ? "is-loaded" : ""} ${
                failed ? "is-error" : ""
            }`}
        >
            {!loaded && !failed && (
                <div className="gallery-photo-placeholder" aria-hidden="true">
                    <div className="spinner-border spinner-border-sm text-secondary" role="status">
                        <span className="visually-hidden">Loading photo...</span>
                    </div>
                </div>
            )}

            {failed ? (
                <div
                    className="gallery-photo-error"
                    onClick={(e) => e.stopPropagation()}
                >
                    <i className="bi bi-image text-secondary mb-2" style={{ fontSize: "1.75rem" }} aria-hidden="true"></i>
                    <p className="small text-muted mb-2">Image could not be loaded</p>
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-danger rounded-pill px-3"
                        onClick={handleRetryImage}
                    >
                        <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                        Retry
                    </button>
                </div>
            ) : (
                <img
                    ref={imgRef}
                    src={activeSrc}
                    alt={alt}
                    loading={eager ? "eager" : "lazy"}
                    fetchPriority={highPriority ? "high" : undefined}
                    decoding="async"
                    onLoad={() => setLoaded(true)}
                    onError={() => {
                        setFailed(true);
                        setLoaded(true);
                    }}
                    style={{ opacity: loaded ? 1 : 0 }}
                />
            )}
        </div>
    );
}

function Gallery() {
    const location = useLocation();
    const isStandaloneGallery = location.pathname === "/gallery";

    // Filter & search state
    const [activeCategory, setActiveCategory] = useState("All");
    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [selectedLocation, setSelectedLocation] = useState("All");
    const [selectedYear, setSelectedYear] = useState("All");
    const [selectedEventType, setSelectedEventType] = useState("All");
    const [selectedPopularity, setSelectedPopularity] = useState("All");
    const [sortBy, setSortBy] = useState("newest");
    const [page, setPage] = useState(1);

    // Filter metadata from MongoDB
    const [categories, setCategories] = useState([]);
    const [availableLocations, setAvailableLocations] = useState([]);
    const [availableYears, setAvailableYears] = useState([2026, 2025, 2024]);
    const [totalPortfolioPhotos, setTotalPortfolioPhotos] = useState(null);

    // Gallery photos state
    const [photos, setPhotos] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState(null);
    const [reloadTick, setReloadTick] = useState(0);

    // Autocomplete state
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [highlightedSuggestion, setHighlightedSuggestion] = useState(-1);
    const searchWrapperRef = useRef(null);
    const debounceTimerRef = useRef(null);
    const requestSeqRef = useRef(0);

    // Filter drawer state & ref (native <dialog>)
    const filterDrawerRef = useRef(null);
    const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
    const [draftFilters, setDraftFilters] = useState({
        category: "All",
        location: "All",
        year: "All",
        eventType: "All",
        popularity: "All",
        sortBy: "newest",
    });

    // Lightbox state & refs (native <dialog>)
    const [selectedIndex, setSelectedIndex] = useState(null);
    const [zoomLevel, setZoomLevel] = useState(1);
    const [lightboxError, setLightboxError] = useState(false);
    const [lightboxRetryCount, setLightboxRetryCount] = useState(0);
    const dialogRef = useRef(null);
    const viewedInSessionRef = useRef(new Set());
    const touchStartXRef = useRef(null);
    const touchStartYRef = useRef(null);

    // Clear any pending search debounce timer on unmount
    useEffect(() => {
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }
        };
    }, []);

    // Load dynamic filter metadata (categories, locations, years) from backend
    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        (async () => {
            try {
                const data = await fetchGalleryFilters(controller.signal);
                if (!active || !data?.success) return;

                if (Array.isArray(data.categories)) {
                    setCategories(data.categories);
                }
                if (Array.isArray(data.locations)) {
                    setAvailableLocations(data.locations);
                }
                if (Array.isArray(data.years) && data.years.length > 0) {
                    setAvailableYears(data.years);
                }
                if (typeof data.totalPhotos === "number") {
                    setTotalPortfolioPhotos(data.totalPhotos);
                }
            } catch (err) {
                if (err.name !== "CanceledError" && err.name !== "AbortError") {
                    console.warn("[Gallery] Could not fetch filter metadata:", err.message);
                }
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [reloadTick]);

    // Fetch filtered, searched, sorted & paginated gallery photos from backend
    useEffect(() => {
        const controller = new AbortController();
        const requestId = ++requestSeqRef.current;
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active || requestId !== requestSeqRef.current) return;

            if (page === 1) {
                setLoading(true);
            } else {
                setLoadingMore(true);
            }
            setError(null);

            try {
                const data = await fetchGalleryPhotos(
                    {
                        category: activeCategory,
                        search: debouncedSearch,
                        location: selectedLocation,
                        year: selectedYear,
                        eventType: selectedEventType,
                        popularity: selectedPopularity,
                        sort: sortBy,
                        page,
                        limit: PAGE_LIMIT,
                    },
                    controller.signal
                );

                if (!active || requestId !== requestSeqRef.current) return;

                if (data?.success && Array.isArray(data.gallery)) {
                    setPhotos((prev) => {
                        if (page === 1) return data.gallery;
                        const existingIds = new Set(prev.map((p) => p._id));
                        const additions = data.gallery.filter((p) => !existingIds.has(p._id));
                        return [...prev, ...additions];
                    });
                    setTotalCount(
                        typeof data.totalCount === "number"
                            ? data.totalCount
                            : data.gallery.length
                    );
                    setHasMore(Boolean(data.hasMore));
                } else {
                    if (page === 1) setPhotos([]);
                    setTotalCount(0);
                    setHasMore(false);
                }
            } catch (err) {
                if (
                    !active ||
                    requestId !== requestSeqRef.current ||
                    err.name === "CanceledError" ||
                    err.name === "AbortError"
                ) {
                    return;
                }
                console.error("[Gallery] Failed to fetch gallery photos:", err);
                const isTimeout = err.code === "ECONNABORTED";
                setError(
                    isTimeout
                        ? "Connection timed out while fetching gallery photos. Please try again."
                        : "Unable to connect to the server to load gallery photos."
                );
                if (page === 1) {
                    setPhotos([]);
                    setTotalCount(0);
                    setHasMore(false);
                }
            } finally {
                if (active && requestId === requestSeqRef.current) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [
        activeCategory,
        debouncedSearch,
        selectedLocation,
        selectedYear,
        selectedEventType,
        selectedPopularity,
        sortBy,
        page,
        reloadTick,
    ]);

    // Close autocomplete dropdown on outside click
    useEffect(() => {
        const handleOutsideClick = (e) => {
            if (
                searchWrapperRef.current &&
                !searchWrapperRef.current.contains(e.target)
            ) {
                setShowSuggestions(false);
            }
        };
        document.addEventListener("pointerdown", handleOutsideClick);
        return () => document.removeEventListener("pointerdown", handleOutsideClick);
    }, []);

    // Build autocomplete suggestions from existing categories + locations + common keywords
    const autocompleteSuggestions = useMemo(() => {
        const term = searchInput.trim().toLowerCase();
        const pool = [];
        const seen = new Set();

        const pushItem = (label, type) => {
            const key = label.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                pool.push({ label, type });
            }
        };

        categories.forEach((c) => {
            if (c?.name) pushItem(c.name, "Category");
        });
        availableLocations.forEach((loc) => {
            if (loc) pushItem(loc, "Location");
        });
        QUICK_SEARCH_KEYWORDS.forEach((kw) => pushItem(kw, "Keyword"));

        if (!term) {
            return pool.slice(0, 7);
        }

        return pool
            .filter((item) => item.label.toLowerCase().includes(term))
            .slice(0, 8);
    }, [searchInput, categories, availableLocations]);

    const hasActiveFilters = useMemo(() => {
        return (
            activeCategory !== "All" ||
            debouncedSearch !== "" ||
            searchInput.trim() !== "" ||
            selectedLocation !== "All" ||
            selectedYear !== "All" ||
            selectedEventType !== "All" ||
            selectedPopularity !== "All" ||
            sortBy !== "newest"
        );
    }, [
        activeCategory,
        debouncedSearch,
        searchInput,
        selectedLocation,
        selectedYear,
        selectedEventType,
        selectedPopularity,
        sortBy,
    ]);

    const activeAdvancedFilterCount = useMemo(() => {
        let count = 0;
        if (activeCategory !== "All") count += 1;
        if (selectedLocation !== "All") count += 1;
        if (selectedYear !== "All") count += 1;
        if (selectedEventType !== "All") count += 1;
        if (selectedPopularity !== "All") count += 1;
        return count;
    }, [
        activeCategory,
        selectedLocation,
        selectedYear,
        selectedEventType,
        selectedPopularity,
    ]);

    const openFilterDrawer = () => {
        setDraftFilters({
            category: activeCategory,
            location: selectedLocation,
            year: selectedYear,
            eventType: selectedEventType,
            popularity: selectedPopularity,
            sortBy,
        });
        const drawer = filterDrawerRef.current;
        if (drawer && !drawer.open) {
            drawer.showModal();
        }
        setFilterDrawerOpen(true);
    };

    const closeFilterDrawer = () => {
        const drawer = filterDrawerRef.current;
        if (drawer && drawer.open) {
            drawer.close();
        }
        setFilterDrawerOpen(false);
    };

    const applyDrawerFilters = () => {
        setActiveCategory(draftFilters.category);
        setSelectedLocation(draftFilters.location);
        setSelectedYear(draftFilters.year);
        setSelectedEventType(draftFilters.eventType);
        setSelectedPopularity(draftFilters.popularity);
        setSortBy(draftFilters.sortBy);
        setPage(1);
        closeFilterDrawer();
    };

    const handleCategorySelect = (catName) => {
        setActiveCategory(catName);
        setPage(1);
    };

    const handleSortChange = (e) => {
        setSortBy(e.target.value);
        setPage(1);
    };

    const handleSearchInputChange = (e) => {
        const nextValue = e.target.value;
        setSearchInput(nextValue);
        setShowSuggestions(true);
        setHighlightedSuggestion(-1);

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        const normalized = nextValue.trim().replace(/\s+/g, " ");
        debounceTimerRef.current = setTimeout(() => {
            setDebouncedSearch((prev) => {
                if (prev === normalized) return prev;
                return normalized;
            });
            setPage(1);
        }, 300);
    };

    const handleClearSearch = () => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        setSearchInput("");
        setDebouncedSearch("");
        setPage(1);
        setShowSuggestions(false);
        setHighlightedSuggestion(-1);
    };

    const handleClearAllFilters = () => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        setActiveCategory("All");
        setSearchInput("");
        setDebouncedSearch("");
        setSelectedLocation("All");
        setSelectedYear("All");
        setSelectedEventType("All");
        setSelectedPopularity("All");
        setSortBy("newest");
        setDraftFilters({
            category: "All",
            location: "All",
            year: "All",
            eventType: "All",
            popularity: "All",
            sortBy: "newest",
        });
        setPage(1);
        setShowSuggestions(false);
        setHighlightedSuggestion(-1);
        if (filterDrawerOpen) {
            closeFilterDrawer();
        }
    };

    const handleRetry = () => {
        setPage(1);
        setReloadTick((t) => t + 1);
    };

    const applySuggestion = (label) => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        const normalized = label.trim().replace(/\s+/g, " ");
        setSearchInput(label);
        setDebouncedSearch(normalized);
        setPage(1);
        setShowSuggestions(false);
        setHighlightedSuggestion(-1);
    };

    const handleSearchKeyDown = (e) => {
        if (e.key === "Escape") {
            if (showSuggestions) {
                e.stopPropagation();
                setShowSuggestions(false);
                setHighlightedSuggestion(-1);
            }
            return;
        }

        if (!showSuggestions || autocompleteSuggestions.length === 0) {
            if (e.key === "Enter") {
                if (debounceTimerRef.current) {
                    clearTimeout(debounceTimerRef.current);
                }
                setDebouncedSearch(searchInput.trim().replace(/\s+/g, " "));
                setPage(1);
                setShowSuggestions(false);
            }
            return;
        }

        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightedSuggestion((prev) =>
                prev < autocompleteSuggestions.length - 1 ? prev + 1 : 0
            );
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightedSuggestion((prev) =>
                prev > 0 ? prev - 1 : autocompleteSuggestions.length - 1
            );
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (
                highlightedSuggestion >= 0 &&
                autocompleteSuggestions[highlightedSuggestion]
            ) {
                applySuggestion(autocompleteSuggestions[highlightedSuggestion].label);
            } else {
                if (debounceTimerRef.current) {
                    clearTimeout(debounceTimerRef.current);
                }
                setDebouncedSearch(searchInput.trim().replace(/\s+/g, " "));
                setPage(1);
                setShowSuggestions(false);
            }
        }
    };

    // ================= LIGHTBOX HANDLERS =================
    const selectedPhoto =
        selectedIndex !== null && photos[selectedIndex] ? photos[selectedIndex] : null;

    const trackPhotoView = useCallback((photo) => {
        if (!photo?._id || viewedInSessionRef.current.has(photo._id)) return;
        viewedInSessionRef.current.add(photo._id);
        recordGalleryPhotoView(photo._id).catch(() => {});
    }, []);

    const openLightbox = (index) => {
        setSelectedIndex(index);
        setZoomLevel(1);
        setLightboxError(false);
        setLightboxRetryCount(0);
        if (photos[index]) {
            trackPhotoView(photos[index]);
        }
    };

    const closeLightbox = useCallback(() => {
        const dialog = dialogRef.current;
        if (dialog && dialog.open) {
            dialog.close();
        }
        setSelectedIndex(null);
        setZoomLevel(1);
        setLightboxError(false);
        setLightboxRetryCount(0);
    }, []);

    const showPrevPhoto = useCallback(() => {
        if (photos.length === 0) return;
        setSelectedIndex((prev) => {
            if (prev === null) return null;
            const nextIdx = prev > 0 ? prev - 1 : photos.length - 1;
            if (photos[nextIdx]) trackPhotoView(photos[nextIdx]);
            return nextIdx;
        });
        setZoomLevel(1);
        setLightboxError(false);
        setLightboxRetryCount(0);
    }, [photos, trackPhotoView]);

    const showNextPhoto = useCallback(() => {
        if (photos.length === 0) return;
        setSelectedIndex((prev) => {
            if (prev === null) return null;
            const nextIdx = prev < photos.length - 1 ? prev + 1 : 0;
            if (photos[nextIdx]) trackPhotoView(photos[nextIdx]);
            return nextIdx;
        });
        setZoomLevel(1);
        setLightboxError(false);
        setLightboxRetryCount(0);
    }, [photos, trackPhotoView]);

    // Sync native <dialog> showModal() with selectedIndex
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (selectedIndex !== null && !dialog.open) {
            dialog.showModal();
        } else if (selectedIndex === null && dialog.open) {
            dialog.close();
        }
    }, [selectedIndex]);

    // Fallback light-dismiss for <dialog closedby="any"> on browsers without support (e.g. Safari)
    useEffect(() => {
        const dialogs = [dialogRef.current, filterDrawerRef.current].filter(Boolean);
        if (dialogs.length === 0 || "closedBy" in HTMLDialogElement.prototype) return;

        const cleanups = dialogs.map((dialog) => {
            const isOutside = (e) => {
                const rect = dialog.getBoundingClientRect();
                return (
                    e.clientX < rect.left ||
                    e.clientX > rect.right ||
                    e.clientY < rect.top ||
                    e.clientY > rect.bottom
                );
            };

            let pressedOutside = false;
            const onPointerDown = (e) => {
                pressedOutside = isOutside(e);
            };
            const onPointerUp = (e) => {
                if (pressedOutside && isOutside(e)) {
                    dialog.close();
                }
                pressedOutside = false;
            };

            dialog.addEventListener("pointerdown", onPointerDown);
            dialog.addEventListener("pointerup", onPointerUp);
            return () => {
                dialog.removeEventListener("pointerdown", onPointerDown);
                dialog.removeEventListener("pointerup", onPointerUp);
            };
        });

        return () => cleanups.forEach((fn) => fn());
    }, []);

    // Keyboard navigation inside open lightbox (ArrowLeft, ArrowRight, Zoom +/-/0)
    useEffect(() => {
        if (selectedIndex === null) return;

        const handleKeyDown = (e) => {
            if (e.key === "ArrowLeft") {
                e.preventDefault();
                showPrevPhoto();
            } else if (e.key === "ArrowRight") {
                e.preventDefault();
                showNextPhoto();
            } else if (e.key === "+" || e.key === "=") {
                e.preventDefault();
                setZoomLevel((z) => Math.min(2.5, Number((z + 0.5).toFixed(2))));
            } else if (e.key === "-") {
                e.preventDefault();
                setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(2))));
            } else if (e.key === "0") {
                e.preventDefault();
                setZoomLevel(1);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [selectedIndex, showPrevPhoto, showNextPhoto]);

    const handleLightboxTouchStart = (e) => {
        if (zoomLevel > 1 || e.touches.length !== 1) return;
        touchStartXRef.current = e.touches[0].clientX;
        touchStartYRef.current = e.touches[0].clientY;
    };

    const handleLightboxTouchEnd = (e) => {
        if (
            zoomLevel > 1 ||
            touchStartXRef.current === null ||
            touchStartYRef.current === null ||
            e.changedTouches.length !== 1
        ) {
            touchStartXRef.current = null;
            touchStartYRef.current = null;
            return;
        }

        const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
        const deltaY = e.changedTouches[0].clientY - touchStartYRef.current;
        touchStartXRef.current = null;
        touchStartYRef.current = null;

        if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX > 0) {
                showPrevPhoto();
            } else {
                showNextPhoto();
            }
        }
    };

    const formatEventDate = (dateVal) => {
        if (!dateVal) return "";
        const parsed = new Date(dateVal);
        if (Number.isNaN(parsed.getTime())) return "";
        return parsed.toLocaleDateString("en-IN", {
            month: "short",
            year: "numeric",
        });
    };

    const isPortfolioEmpty =
        !loading &&
        !error &&
        photos.length === 0 &&
        !hasActiveFilters &&
        totalPortfolioPhotos === 0;

    return (
        <div className="gallery-page">
            {/* Compact Header Section */}
            <section className="gallery-header text-center">
                <div className="container">
                    <p className="gallery-small-title mb-1">MAHA CREATIVE PHOTOGRAPHY</p>
                    {isStandaloneGallery ? (
                        <h1 className="h2 fw-bold">
                            Our <span>Gallery</span>
                        </h1>
                    ) : (
                        <h2 className="h2 fw-bold">
                            Our <span className="pink-text">Gallery</span>
                        </h2>
                    )}
                    <p className="gallery-subtitle mx-auto mb-0">
                        Explore our curated portfolio across weddings, pre-weddings, events, and portraits.
                    </p>
                </div>
            </section>

            {/* Main Gallery Section */}
            <section className="container pb-5">
                {/* Compact Search + Filters Trigger + Sort + Category Chips */}
                <div className="gallery-controls-shell">
                    <div className="gallery-compact-toolbar">
                        <div className="gallery-search-wrapper" ref={searchWrapperRef}>
                            <div className="gallery-search-box">
                                <i
                                    className="bi bi-search gallery-search-icon"
                                    aria-hidden="true"
                                ></i>
                                <input
                                    id="gallery-search-input"
                                    aria-label="Search gallery photos"
                                    type="search"
                                    className="gallery-search-input"
                                    placeholder="Search title, category, location, event..."
                                    value={searchInput}
                                    onChange={handleSearchInputChange}
                                    onFocus={() => setShowSuggestions(true)}
                                    onKeyDown={handleSearchKeyDown}
                                    role="combobox"
                                    aria-expanded={showSuggestions && autocompleteSuggestions.length > 0}
                                    aria-controls="gallery-autocomplete-listbox"
                                    aria-autocomplete="list"
                                    autoComplete="off"
                                />
                                {searchInput && (
                                    <button
                                        type="button"
                                        className="gallery-search-clear"
                                        aria-label="Clear search"
                                        onClick={handleClearSearch}
                                    >
                                        <i className="bi bi-x-lg" aria-hidden="true"></i>
                                    </button>
                                )}
                            </div>

                            {showSuggestions && autocompleteSuggestions.length > 0 && (
                                <ul
                                    id="gallery-autocomplete-listbox"
                                    className="gallery-autocomplete-list"
                                    role="listbox"
                                    aria-label="Search suggestions"
                                >
                                    {autocompleteSuggestions.map((item, idx) => (
                                        <li
                                            key={`${item.type}-${item.label}`}
                                            role="option"
                                            aria-selected={highlightedSuggestion === idx}
                                        >
                                            <button
                                                type="button"
                                                className={`gallery-autocomplete-item ${
                                                    highlightedSuggestion === idx
                                                        ? "is-highlighted"
                                                        : ""
                                                }`}
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => applySuggestion(item.label)}
                                            >
                                                <span>
                                                    <i
                                                        className="bi bi-search me-2 opacity-50"
                                                        aria-hidden="true"
                                                    ></i>
                                                    {item.label}
                                                </span>
                                                <span className="gallery-autocomplete-type">
                                                    {item.type}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        {/* Collapsible Filters Trigger Button */}
                        <button
                            type="button"
                            className={`gallery-filters-trigger-btn ${
                                activeAdvancedFilterCount > 0 ? "has-active" : ""
                            }`}
                            aria-haspopup="dialog"
                            aria-expanded={filterDrawerOpen}
                            aria-controls="gallery-filters-drawer"
                            onClick={openFilterDrawer}
                        >
                            <i className="bi bi-sliders2" aria-hidden="true"></i>
                            <span>Filters</span>
                            {activeAdvancedFilterCount > 0 && (
                                <span className="gallery-filters-badge">
                                    {activeAdvancedFilterCount}
                                </span>
                            )}
                        </button>

                        {/* Compact Sort Select */}
                        <div className="gallery-compact-sort">
                            <select
                                id="filter-sort"
                                aria-label="Sort gallery photos"
                                className={`gallery-filter-select ${
                                    sortBy !== "newest" ? "is-active-filter" : ""
                                }`}
                                value={sortBy}
                                onChange={handleSortChange}
                            >
                                <option value="newest">Sort: Newest</option>
                                <option value="oldest">Sort: Oldest</option>
                                <option value="popular">Sort: Popular</option>
                                <option value="az">Sort: A–Z</option>
                            </select>
                        </div>
                    </div>

                    {/* Compact Horizontal Scrollable Category Chips */}
                    <div
                        className="gallery-category-chips"
                        role="navigation"
                        aria-label="Photography categories"
                    >
                        <button
                            type="button"
                            className={`gallery-category-chip ${
                                activeCategory === "All" ? "is-active" : ""
                            }`}
                            aria-pressed={activeCategory === "All"}
                            onClick={() => handleCategorySelect("All")}
                        >
                            <span>All Photos</span>
                            {typeof totalPortfolioPhotos === "number" && (
                                <span className="gallery-chip-count">{totalPortfolioPhotos}</span>
                            )}
                        </button>

                        {categories.map((cat) => {
                            const isActive = activeCategory === cat.name;
                            return (
                                <button
                                    key={cat._id || cat.name}
                                    type="button"
                                    className={`gallery-category-chip ${isActive ? "is-active" : ""}`}
                                    aria-pressed={isActive}
                                    onClick={() => handleCategorySelect(cat.name)}
                                >
                                    <span>{cat.name}</span>
                                    <span className="gallery-chip-count">{cat.photoCount ?? 0}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Results Count & Active Filter Pills */}
                <div className="gallery-results-bar">
                    <p className="gallery-count-text" aria-live="polite">
                        {loading ? (
                            "Searching gallery..."
                        ) : (
                            <>
                                Showing <strong>{photos.length}</strong> of{" "}
                                <strong>{totalCount}</strong>{" "}
                                {totalCount === 1 ? "photo" : "photos"}
                            </>
                        )}
                    </p>

                    <div className="gallery-active-pills">
                        {activeCategory !== "All" && (
                            <span className="gallery-active-pill">
                                Category: {activeCategory}
                                <button
                                    type="button"
                                    aria-label={`Remove ${activeCategory} filter`}
                                    onClick={() => handleCategorySelect("All")}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {debouncedSearch && (
                            <span className="gallery-active-pill">
                                Search: "{debouncedSearch}"
                                <button
                                    type="button"
                                    aria-label="Clear search filter"
                                    onClick={handleClearSearch}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {selectedLocation !== "All" && (
                            <span className="gallery-active-pill">
                                Location: {selectedLocation}
                                <button
                                    type="button"
                                    aria-label="Remove location filter"
                                    onClick={() => {
                                        setSelectedLocation("All");
                                        setPage(1);
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {selectedYear !== "All" && (
                            <span className="gallery-active-pill">
                                Year: {selectedYear}
                                <button
                                    type="button"
                                    aria-label="Remove year filter"
                                    onClick={() => {
                                        setSelectedYear("All");
                                        setPage(1);
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {selectedEventType !== "All" && (
                            <span className="gallery-active-pill">
                                Type: {selectedEventType}
                                <button
                                    type="button"
                                    aria-label="Remove event type filter"
                                    onClick={() => {
                                        setSelectedEventType("All");
                                        setPage(1);
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {selectedPopularity !== "All" && (
                            <span className="gallery-active-pill">
                                {POPULARITY_LABELS[selectedPopularity] || selectedPopularity}
                                <button
                                    type="button"
                                    aria-label="Remove popularity filter"
                                    onClick={() => {
                                        setSelectedPopularity("All");
                                        setPage(1);
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {sortBy !== "newest" && (
                            <span className="gallery-active-pill">
                                Sort: {SORT_LABELS[sortBy] || sortBy}
                                <button
                                    type="button"
                                    aria-label="Reset sorting"
                                    onClick={() => {
                                        setSortBy("newest");
                                        setPage(1);
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        )}

                        {hasActiveFilters && (
                            <button
                                type="button"
                                className="gallery-clear-all-btn"
                                onClick={handleClearAllFilters}
                            >
                                <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true"></i>
                                Clear All Filters
                            </button>
                        )}
                    </div>
                </div>

                {/* Loading Skeleton State */}
                {loading && (
                    <div className="py-2" aria-busy="true" aria-label="Loading gallery photos">
                        <div className="gallery-skeleton-grid">
                            {[1, 2, 3, 4, 5, 6].map((idx) => (
                                <div
                                    className="gallery-skeleton-card"
                                    key={`skeleton-${idx}`}
                                ></div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Error State */}
                {!loading && error && (
                    <div className="text-center py-5">
                        <div
                            className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3 text-danger"
                            style={{
                                width: "70px",
                                height: "70px",
                                background: "rgba(220, 53, 69, 0.1)",
                            }}
                        >
                            <i
                                className="bi bi-exclamation-triangle"
                                style={{ fontSize: "32px" }}
                                aria-hidden="true"
                            ></i>
                        </div>
                        <h3 className="fw-bold mb-2">Unable to Load Gallery</h3>
                        <p className="text-muted mb-4">{error}</p>
                        <button
                            type="button"
                            className="btn btn-outline-danger px-4 rounded-pill"
                            onClick={handleRetry}
                        >
                            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                            Retry Loading
                        </button>
                    </div>
                )}

                {/* Empty Portfolio State (No photos uploaded in DB at all) */}
                {isPortfolioEmpty && (
                    <div className="text-center py-5 my-3">
                        <div
                            className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
                            style={{
                                width: "80px",
                                height: "80px",
                                background: "rgba(255, 20, 147, 0.1)",
                                color: "#ff1493",
                            }}
                        >
                            <i
                                className="bi bi-camera"
                                style={{ fontSize: "36px" }}
                                aria-hidden="true"
                            ></i>
                        </div>
                        <h3 className="fw-bold mb-2">No Gallery Photos Yet</h3>
                        <p className="text-muted mx-auto mb-4" style={{ maxWidth: "500px" }}>
                            Our portfolio is currently being curated. Images added by the admin
                            will appear here shortly.
                        </p>
                        <div className="d-flex justify-content-center gap-3 flex-wrap">
                            <Link to="/packages" className="btn btn-pink px-4 py-2">
                                Explore Packages
                            </Link>
                            <Link to="/contact" className="btn btn-outline-dark px-4 py-2">
                                Contact Studio
                            </Link>
                        </div>
                    </div>
                )}

                {/* Empty Search / Filtered Results State */}
                {!loading && !error && !isPortfolioEmpty && photos.length === 0 && (
                    <div className="text-center py-5 my-2">
                        <div
                            className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
                            style={{
                                width: "74px",
                                height: "74px",
                                background: "rgba(255, 20, 147, 0.1)",
                                color: "#ff1493",
                            }}
                        >
                            <i
                                className="bi bi-images"
                                style={{ fontSize: "32px" }}
                                aria-hidden="true"
                            ></i>
                        </div>
                        <h3 className="fw-bold mb-2">No photos found</h3>
                        <p className="text-muted mx-auto mb-4" style={{ maxWidth: "480px" }}>
                            Try adjusting your search keywords, changing the selected category, or
                            clearing one or more active filters.
                        </p>
                        <button
                            type="button"
                            className="btn btn-pink rounded-pill px-4 py-2"
                            onClick={handleClearAllFilters}
                        >
                            <i
                                className="bi bi-arrow-counterclockwise me-2"
                                aria-hidden="true"
                            ></i>
                            Clear All Filters
                        </button>
                    </div>
                )}

                {/* Responsive Masonry Gallery Grid */}
                {!loading && !error && photos.length > 0 && (
                    <>
                        <div
                            className={`gallery-masonry ${
                                photos.length < 3 ? "gallery-masonry-compact" : ""
                            }`}
                        >
                            {photos.map((photo, index) => {
                                const photoKey = photo._id || `${photo.title}-${index}`;
                                const resolvedSrc = getOptimizedImageUrl(
                                    photo.imageUrl || photo.image,
                                    { width: 1080 }
                                );
                                const eventDateLabel = formatEventDate(photo.eventDate);

                                return (
                                    <div className="gallery-masonry-item" key={photoKey}>
                                        <article
                                            className="gallery-photo-card"
                                            onClick={() => openLightbox(index)}
                                        >
                                            {/* Featured / Popular Indicators */}
                                            {(photo.isFeatured || photo.isPopular) && (
                                                <div className="gallery-photo-badges">
                                                    {photo.isFeatured && (
                                                        <span className="gallery-status-badge featured">
                                                            <i
                                                                className="bi bi-star-fill"
                                                                aria-hidden="true"
                                                            ></i>
                                                            Featured
                                                        </span>
                                                    )}
                                                    {photo.isPopular && (
                                                        <span className="gallery-status-badge popular">
                                                            <i
                                                                className="bi bi-fire"
                                                                aria-hidden="true"
                                                            ></i>
                                                            Popular
                                                        </span>
                                                    )}
                                                </div>
                                            )}

                                            <GalleryCardImage
                                                src={resolvedSrc}
                                                alt={
                                                    photo.title
                                                        ? `${photo.title}${
                                                              photo.category
                                                                  ? ` - ${photo.category}`
                                                                  : ""
                                                          }`
                                                        : "Studio photography"
                                                }
                                                eager={index < 3}
                                                highPriority={index === 0}
                                            />

                                            <div className="gallery-photo-overlay">
                                                {photo.category && (
                                                    <span className="gallery-category-badge mb-1">
                                                        {photo.category}
                                                    </span>
                                                )}

                                                <h3 className="gallery-photo-title">
                                                    {photo.title}
                                                </h3>

                                                {(photo.location ||
                                                    eventDateLabel ||
                                                    photo.eventType ||
                                                    photo.eventName) && (
                                                    <div className="gallery-photo-meta">
                                                        {photo.eventName && (
                                                            <span>
                                                                <i
                                                                    className="bi bi-calendar-event"
                                                                    aria-hidden="true"
                                                                ></i>
                                                                {photo.eventName}
                                                            </span>
                                                        )}
                                                        {photo.location && (
                                                            <span>
                                                                <i
                                                                    className="bi bi-geo-alt-fill"
                                                                    aria-hidden="true"
                                                                ></i>
                                                                {photo.location}
                                                            </span>
                                                        )}
                                                        {eventDateLabel && (
                                                            <span>{eventDateLabel}</span>
                                                        )}
                                                        {photo.eventType && (
                                                            <span>{photo.eventType}</span>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="gallery-photo-actions">
                                                    <button
                                                        type="button"
                                                        className="gallery-view-btn"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            openLightbox(index);
                                                        }}
                                                    >
                                                        View Photo
                                                    </button>
                                                </div>
                                            </div>
                                        </article>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Load More Pagination */}
                        {hasMore && (
                            <div className="text-center mt-5">
                                <button
                                    type="button"
                                    className="btn btn-pink rounded-pill px-5 py-2 d-inline-flex align-items-center gap-2"
                                    onClick={() => setPage((p) => p + 1)}
                                    disabled={loadingMore}
                                >
                                    {loadingMore && (
                                        <span
                                            className="spinner-border spinner-border-sm"
                                            role="status"
                                            aria-hidden="true"
                                        ></span>
                                    )}
                                    {loadingMore ? "Loading More..." : "Load More Photos"}
                                </button>
                            </div>
                        )}
                    </>
                )}
            </section>

            {/* ================= COLLAPSIBLE ADVANCED FILTER DRAWER (<dialog>) ================= */}
            <dialog
                ref={filterDrawerRef}
                id="gallery-filters-drawer"
                className="gallery-filter-drawer"
                closedby="any"
                aria-labelledby="gallery-filter-drawer-title"
                onClose={() => setFilterDrawerOpen(false)}
            >
                <div className="gallery-drawer-header">
                    <div>
                        <h2 id="gallery-filter-drawer-title" className="h5 fw-bold mb-0">
                            <i className="bi bi-sliders2 me-2" aria-hidden="true"></i>
                            Advanced Filters
                        </h2>
                        <small className="text-muted">
                            Refine photos by category, event type, location, year, and highlights
                        </small>
                    </div>
                    <button
                        type="button"
                        className="gallery-drawer-close"
                        aria-label="Close filters panel"
                        onClick={closeFilterDrawer}
                    >
                        ×
                    </button>
                </div>

                <div className="gallery-drawer-body">
                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-category">Photography Category</label>
                        <select
                            id="drawer-filter-category"
                            className={`gallery-filter-select ${
                                draftFilters.category !== "All" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.category}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    category: e.target.value,
                                }))
                            }
                            autoFocus
                        >
                            <option value="All">
                                {typeof totalPortfolioPhotos === "number"
                                    ? `All Photos (${totalPortfolioPhotos})`
                                    : "All Photos"}
                            </option>
                            {categories.map((cat) => (
                                <option key={cat._id || cat.name} value={cat.name}>
                                    {cat.name} ({cat.photoCount ?? 0})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-event-type">Event Type</label>
                        <select
                            id="drawer-filter-event-type"
                            className={`gallery-filter-select ${
                                draftFilters.eventType !== "All" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.eventType}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    eventType: e.target.value,
                                }))
                            }
                        >
                            <option value="All">All Event Types</option>
                            <option value="Outdoor">Outdoor</option>
                            <option value="Indoor">Indoor</option>
                        </select>
                    </div>

                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-location">Location</label>
                        <select
                            id="drawer-filter-location"
                            className={`gallery-filter-select ${
                                draftFilters.location !== "All" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.location}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    location: e.target.value,
                                }))
                            }
                        >
                            <option value="All">All Locations</option>
                            {availableLocations.map((loc) => (
                                <option key={loc} value={loc}>
                                    {loc}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-year">Date / Year</label>
                        <select
                            id="drawer-filter-year"
                            className={`gallery-filter-select ${
                                draftFilters.year !== "All" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.year}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    year: e.target.value,
                                }))
                            }
                        >
                            <option value="All">All Years</option>
                            {availableYears.map((yr) => (
                                <option key={yr} value={String(yr)}>
                                    {yr}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-popularity">
                            Popular Images &amp; Recently Added
                        </label>
                        <select
                            id="drawer-filter-popularity"
                            className={`gallery-filter-select ${
                                draftFilters.popularity !== "All" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.popularity}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    popularity: e.target.value,
                                }))
                            }
                        >
                            <option value="All">All Photos</option>
                            <option value="popular">Popular Images</option>
                            <option value="featured">Featured Photos</option>
                            <option value="recent">Recently Added</option>
                        </select>
                    </div>

                    <div className="gallery-filter-field">
                        <label htmlFor="drawer-filter-sort">Sort Order</label>
                        <select
                            id="drawer-filter-sort"
                            className={`gallery-filter-select ${
                                draftFilters.sortBy !== "newest" ? "is-active-filter" : ""
                            }`}
                            value={draftFilters.sortBy}
                            onChange={(e) =>
                                setDraftFilters((prev) => ({
                                    ...prev,
                                    sortBy: e.target.value,
                                }))
                            }
                        >
                            <option value="newest">Newest First</option>
                            <option value="oldest">Oldest First</option>
                            <option value="popular">Most Popular</option>
                            <option value="az">Alphabetical (A–Z)</option>
                        </select>
                    </div>
                </div>

                <div className="gallery-drawer-footer">
                    <button
                        type="button"
                        className="btn btn-outline-secondary rounded-pill px-3"
                        onClick={handleClearAllFilters}
                    >
                        Clear All
                    </button>
                    <button
                        type="button"
                        className="btn btn-pink rounded-pill px-4"
                        onClick={applyDrawerFilters}
                    >
                        Apply Filters
                    </button>
                </div>
            </dialog>

            {/* ================= FULLSCREEN PHOTO LIGHTBOX (<dialog>) ================= */}
            <dialog
                ref={dialogRef}
                className="gallery-lightbox"
                closedby="any"
                aria-labelledby="lightbox-photo-title"
                onClose={() => {
                    setSelectedIndex(null);
                    setZoomLevel(1);
                }}
            >
                {selectedPhoto && (
                    <div className="gallery-lightbox-inner">
                        {/* Top Toolbar */}
                        <div className="gallery-lightbox-topbar">
                            <span className="small text-light opacity-75 fw-semibold">
                                Photo {(selectedIndex ?? 0) + 1} of {photos.length}
                            </span>

                            <div className="gallery-lightbox-controls">
                                <button
                                    type="button"
                                    className="gallery-lb-btn"
                                    aria-label="Zoom out"
                                    disabled={zoomLevel <= 1}
                                    onClick={() =>
                                        setZoomLevel((z) =>
                                            Math.max(1, Number((z - 0.5).toFixed(2)))
                                        )
                                    }
                                >
                                    <i className="bi bi-zoom-out" aria-hidden="true"></i>
                                </button>

                                <button
                                    type="button"
                                    className="gallery-lb-btn"
                                    aria-label="Reset zoom"
                                    onClick={() => setZoomLevel(1)}
                                >
                                    {Math.round(zoomLevel * 100)}%
                                </button>

                                <button
                                    type="button"
                                    className="gallery-lb-btn"
                                    aria-label="Zoom in"
                                    disabled={zoomLevel >= 2.5}
                                    onClick={() =>
                                        setZoomLevel((z) =>
                                            Math.min(2.5, Number((z + 0.5).toFixed(2)))
                                        )
                                    }
                                >
                                    <i className="bi bi-zoom-in" aria-hidden="true"></i>
                                </button>

                                <button
                                    type="button"
                                    className="gallery-lb-btn gallery-lb-close"
                                    aria-label="Close photo preview"
                                    onClick={closeLightbox}
                                    autoFocus
                                >
                                    ×
                                </button>
                            </div>
                        </div>

                        {/* Image Stage with Prev/Next & Touch Swipe */}
                        <div
                            className="gallery-lightbox-stage"
                            onTouchStart={handleLightboxTouchStart}
                            onTouchEnd={handleLightboxTouchEnd}
                        >
                            {photos.length > 1 && (
                                <button
                                    type="button"
                                    className="gallery-lb-nav prev"
                                    aria-label="Previous photo"
                                    onClick={showPrevPhoto}
                                >
                                    <i className="bi bi-chevron-left" aria-hidden="true"></i>
                                </button>
                            )}

                            {lightboxError ? (
                                <div className="text-center p-4 text-light">
                                    <i className="bi bi-exclamation-circle fs-2 text-warning d-block mb-2" aria-hidden="true"></i>
                                    <p className="mb-3">Unable to load high-resolution photo.</p>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-pink rounded-pill px-4"
                                        onClick={() => {
                                            setLightboxError(false);
                                            setLightboxRetryCount((c) => c + 1);
                                        }}
                                    >
                                        <i className="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                                        Retry Photo
                                    </button>
                                </div>
                            ) : (
                                <img
                                    src={appendRetryQueryParam(
                                        getOptimizedImageUrl(
                                            selectedPhoto.fullImageUrl ||
                                                selectedPhoto.imageUrl ||
                                                selectedPhoto.image,
                                            { width: null, quality: "original" }
                                        ),
                                        lightboxRetryCount
                                    )}
                                    alt={selectedPhoto.title || "Gallery photo preview"}
                                    className="gallery-lightbox-img"
                                    onError={() => setLightboxError(true)}
                                    style={
                                        zoomLevel > 1
                                            ? {
                                                  width: `${zoomLevel * 100}%`,
                                                  maxWidth: "none",
                                                  maxHeight: "none",
                                                  cursor: "zoom-out",
                                              }
                                            : { cursor: "zoom-in" }
                                    }
                                    onClick={() =>
                                        setZoomLevel((z) => (z === 1 ? 1.75 : 1))
                                    }
                                />
                            )}

                            {photos.length > 1 && (
                                <button
                                    type="button"
                                    className="gallery-lb-nav next"
                                    aria-label="Next photo"
                                    onClick={showNextPhoto}
                                >
                                    <i className="bi bi-chevron-right" aria-hidden="true"></i>
                                </button>
                            )}
                        </div>

                        {/* Caption & Metadata */}
                        <div className="gallery-lightbox-caption">
                            <div className="d-flex justify-content-center align-items-center gap-2 flex-wrap">
                                {selectedPhoto.category && (
                                    <span
                                        className="badge bg-danger rounded-pill px-3 py-1 text-uppercase"
                                        style={{ fontSize: "11px", letterSpacing: "1px" }}
                                    >
                                        {selectedPhoto.category}
                                    </span>
                                )}
                                {selectedPhoto.isFeatured && (
                                    <span className="badge bg-warning text-dark rounded-pill px-2 py-1">
                                        Featured
                                    </span>
                                )}
                                {selectedPhoto.isPopular && (
                                    <span className="badge bg-secondary rounded-pill px-2 py-1">
                                        Popular
                                    </span>
                                )}
                            </div>

                            <h1 id="lightbox-photo-title">{selectedPhoto.title}</h1>

                            {(selectedPhoto.eventName ||
                                selectedPhoto.location ||
                                selectedPhoto.eventDate ||
                                selectedPhoto.eventType) && (
                                <div className="gallery-lightbox-meta">
                                    {selectedPhoto.eventName && (
                                        <span>
                                            <i
                                                className="bi bi-calendar-event me-1"
                                                aria-hidden="true"
                                            ></i>
                                            {selectedPhoto.eventName}
                                        </span>
                                    )}
                                    {selectedPhoto.location && (
                                        <span>
                                            <i
                                                className="bi bi-geo-alt-fill me-1"
                                                aria-hidden="true"
                                            ></i>
                                            {selectedPhoto.location}
                                        </span>
                                    )}
                                    {selectedPhoto.eventDate && (
                                        <span>
                                            <i
                                                className="bi bi-clock me-1"
                                                aria-hidden="true"
                                            ></i>
                                            {formatEventDate(selectedPhoto.eventDate)}
                                        </span>
                                    )}
                                    {selectedPhoto.eventType && (
                                        <span>
                                            <i
                                                className="bi bi-sun me-1"
                                                aria-hidden="true"
                                            ></i>
                                            {selectedPhoto.eventType}
                                        </span>
                                    )}
                                </div>
                            )}

                            {selectedPhoto.description && (
                                <p className="gallery-lightbox-desc">
                                    {selectedPhoto.description}
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </dialog>
        </div>
    );
}

export default Gallery;
