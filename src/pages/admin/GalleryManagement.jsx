import React, { useEffect, useState, useMemo, useCallback } from "react";
import { Link } from "react-router-dom";
import {
    API_URL,
    fetchGalleryCategories,
    createGalleryCategory,
    updateGalleryCategory,
    deleteGalleryCategory,
    resolveImageUrl,
    NEUTRAL_PLACEHOLDER_IMAGE,
} from "../../services/api";

const INITIAL_FORM = {
    title: "",
    category: "",
    eventName: "",
    location: "",
    eventDate: "",
    eventType: "",
    description: "",
    isFeatured: false,
    isPopular: false,
};

function GalleryManagement() {
    const [gallery, setGallery] = useState([]);
    const [categories, setCategories] = useState([]);
    const [loading, setLoading] = useState(true);
    const [categoriesLoading, setCategoriesLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [statusMessage, setStatusMessage] = useState({ type: "", text: "" });
    const [sessionExpired, setSessionExpired] = useState(false);

    // Gallery form state
    const [form, setForm] = useState(INITIAL_FORM);
    const [image, setImage] = useState(null);
    const [preview, setPreview] = useState("");
    const [existingImageUrl, setExistingImageUrl] = useState("");
    const [editingId, setEditingId] = useState(null);

    // Admin list filter state
    const [adminFilterCategory, setAdminFilterCategory] = useState("All");
    const [adminSearch, setAdminSearch] = useState("");

    // Category management state
    const [newCategoryName, setNewCategoryName] = useState("");
    const [categoryBusy, setCategoryBusy] = useState(false);
    const [editingCategoryId, setEditingCategoryId] = useState(null);
    const [editingCategoryName, setEditingCategoryName] = useState("");
    const [reassignState, setReassignState] = useState(null); // { categoryId, categoryName, assignedCount, targetCategory }
    const [categoryNotice, setCategoryNotice] = useState({ type: "", text: "" });

    const showMessage = useCallback((type, text) => {
        setStatusMessage({ type, text });
        setTimeout(() => {
            setStatusMessage((prev) => (prev.text === text ? { type: "", text: "" } : prev));
        }, 5500);
    }, []);

    const showCategoryNotice = useCallback((type, text) => {
        setCategoryNotice({ type, text });
        setTimeout(() => {
            setCategoryNotice((prev) => (prev.text === text ? { type: "", text: "" } : prev));
        }, 5500);
    }, []);

    // ================= FETCH GALLERY & CATEGORIES =================
    const loadGalleryAndCategories = useCallback(async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        try {
            const [galleryRes, catData] = await Promise.all([
                fetch(`${API_URL}/api/gallery`, { signal: controller.signal }),
                fetchGalleryCategories(controller.signal),
            ]);

            clearTimeout(timeoutId);

            if (!galleryRes.ok) {
                throw new Error(`Server returned status ${galleryRes.status}`);
            }

            const galleryData = await galleryRes.json();

            if (galleryData.success && Array.isArray(galleryData.gallery)) {
                setGallery(galleryData.gallery);
            } else {
                showMessage("danger", galleryData.message || "Failed to load gallery images");
            }

            if (catData?.success && Array.isArray(catData.categories)) {
                setCategories(catData.categories);
            }
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === "AbortError" || error.name === "CanceledError") return;
            console.error("Fetch gallery error:", error);
            showMessage("danger", "Unable to connect to server to fetch gallery.");
        } finally {
            setLoading(false);
            setCategoriesLoading(false);
        }
    }, [showMessage]);

    useEffect(() => {
        let active = true;
        (async () => {
            await Promise.resolve();
            if (!active) return;
            await loadGalleryAndCategories();
        })();
        return () => {
            active = false;
        };
    }, [loadGalleryAndCategories]);

    // ================= FORM INPUT HANDLERS =================
    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setForm((prev) => ({
            ...prev,
            [name]: type === "checkbox" ? checked : value,
        }));
    };

    const handleImageChange = (e) => {
        const selectedFile = e.target.files[0];

        if (!selectedFile) {
            setImage(null);
            setPreview(existingImageUrl ? resolveImageUrl(existingImageUrl) : "");
            return;
        }

        const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/jpg", "image/gif"];
        if (!allowedTypes.includes(selectedFile.type)) {
            showMessage("danger", "Invalid file type. Please select a JPG, PNG, WEBP, or GIF image.");
            e.target.value = "";
            setImage(null);
            setPreview(existingImageUrl ? resolveImageUrl(existingImageUrl) : "");
            return;
        }

        if (selectedFile.size > 15 * 1024 * 1024) {
            showMessage("danger", "Image file exceeds the 15MB limit. Please choose a smaller photo.");
            e.target.value = "";
            setImage(null);
            setPreview(existingImageUrl ? resolveImageUrl(existingImageUrl) : "");
            return;
        }

        setImage(selectedFile);
        setPreview(URL.createObjectURL(selectedFile));
    };

    const resetForm = () => {
        setEditingId(null);
        setForm(INITIAL_FORM);
        setImage(null);
        setPreview("");
        setExistingImageUrl("");

        const fileInput = document.getElementById("galleryImage");
        if (fileInput) {
            fileInput.value = "";
        }
    };

    // ================= SUBMIT PHOTO =================
    const handleSubmit = async (e) => {
        e.preventDefault();

        const cleanTitle = form.title.trim();
        const cleanCategory = form.category.trim();

        if (!cleanTitle || !cleanCategory) {
            showMessage("warning", "Please provide both a title and a photography category.");
            return;
        }

        if (!editingId && !image) {
            showMessage("warning", "Please select an image file to upload.");
            return;
        }

        setSubmitting(true);
        setStatusMessage({ type: "", text: "" });

        try {
            const token = localStorage.getItem("token");
            if (!token) {
                showMessage("danger", "Admin authorization token missing. Please log in again.");
                setSubmitting(false);
                return;
            }

            const formData = new FormData();
            formData.append("title", cleanTitle);
            formData.append("category", cleanCategory);
            formData.append("eventName", form.eventName.trim());
            formData.append("location", form.location.trim());
            formData.append("eventDate", form.eventDate || "");
            formData.append("eventType", form.eventType || "");
            formData.append("description", form.description.trim());
            formData.append("isFeatured", String(Boolean(form.isFeatured)));
            formData.append("isPopular", String(Boolean(form.isPopular)));

            if (image) {
                formData.append("image", image);
            }

            const endpoint = editingId
                ? `${API_URL}/api/gallery/${editingId}`
                : `${API_URL}/api/gallery`;

            const response = await fetch(endpoint, {
                method: editingId ? "PUT" : "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                },
                body: formData,
            });

            const data = await response.json();

            if (!response.ok) {
                if (response.status === 401) {
                    localStorage.removeItem("token");
                    localStorage.removeItem("user");
                    setSessionExpired(true);
                    setStatusMessage({
                        type: "danger",
                        text: "Your admin session has expired. Please log in again to upload or edit gallery images.",
                    });
                    return;
                }
                showMessage("danger", data.message || "Failed to save gallery item.");
                return;
            }

            showMessage(
                "success",
                editingId
                    ? "Gallery item updated successfully!"
                    : "New gallery image uploaded and published to portfolio successfully!"
            );

            resetForm();
            await loadGalleryAndCategories();
        } catch (error) {
            console.error("Save gallery error:", error);
            showMessage("danger", "Network error: Unable to connect to server.");
        } finally {
            setSubmitting(false);
        }
    };

    // ================= EDIT PHOTO =================
    const handleEdit = (item) => {
        setEditingId(item._id);

        let formattedDate = "";
        if (item.eventDate) {
            const parsed = new Date(item.eventDate);
            if (!Number.isNaN(parsed.getTime())) {
                formattedDate = parsed.toISOString().slice(0, 10);
            }
        }

        setForm({
            title: item.title || "",
            category: item.category || "",
            eventName: item.eventName || "",
            location: item.location || "",
            eventDate: formattedDate,
            eventType: item.eventType || "",
            description: item.description || "",
            isFeatured: Boolean(item.isFeatured),
            isPopular: Boolean(item.isPopular),
        });

        setImage(null);
        const currentImg = item.imageUrl || item.image || "";
        setExistingImageUrl(currentImg);
        setPreview(currentImg ? resolveImageUrl(currentImg) : "");

        const fileInput = document.getElementById("galleryImage");
        if (fileInput) {
            fileInput.value = "";
        }

        window.scrollTo({
            top: 0,
            behavior: "smooth",
        });
    };

    // ================= DELETE PHOTO =================
    const handleDelete = async (id, title) => {
        const confirmDelete = window.confirm(
            `Are you sure you want to permanently delete "${title || "this gallery photo"}"? This will remove the image from the portfolio and storage.`
        );

        if (!confirmDelete) return;

        setDeletingId(id);

        try {
            const token = localStorage.getItem("token");
            if (!token) {
                showMessage("danger", "Admin authorization required. Please log in.");
                setDeletingId(null);
                return;
            }

            const response = await fetch(`${API_URL}/api/gallery/${id}`, {
                method: "DELETE",
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            });

            const data = await response.json();

            if (!response.ok) {
                if (response.status === 401) {
                    localStorage.removeItem("token");
                    localStorage.removeItem("user");
                    setSessionExpired(true);
                    setStatusMessage({
                        type: "danger",
                        text: "Your admin session has expired. Please log in again.",
                    });
                    return;
                }
                showMessage("danger", data.message || "Failed to delete gallery image.");
                return;
            }

            if (editingId === id) {
                resetForm();
            }
            showMessage("success", "Gallery image permanently deleted from portfolio.");
            await loadGalleryAndCategories();
        } catch (error) {
            console.error("Delete gallery error:", error);
            showMessage("danger", "Unable to connect to server to delete image.");
        } finally {
            setDeletingId(null);
        }
    };

    // ================= CATEGORY MANAGEMENT HANDLERS =================
    const handleAddCategory = async (e) => {
        e.preventDefault();
        const trimmed = newCategoryName.trim().replace(/\s+/g, " ");
        if (!trimmed) {
            showCategoryNotice("warning", "Please enter a category name.");
            return;
        }

        const exists = categories.some(
            (c) => c.name.toLowerCase() === trimmed.toLowerCase()
        );
        if (exists) {
            showCategoryNotice("warning", `Category "${trimmed}" already exists.`);
            return;
        }

        setCategoryBusy(true);
        try {
            const res = await createGalleryCategory(trimmed);
            showCategoryNotice("success", res.message || `Category "${trimmed}" added.`);
            setNewCategoryName("");
            await loadGalleryAndCategories();
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to create category.";
            showCategoryNotice("danger", msg);
        } finally {
            setCategoryBusy(false);
        }
    };

    const handleSaveCategoryEdit = async (catId) => {
        const trimmed = editingCategoryName.trim().replace(/\s+/g, " ");
        if (!trimmed) {
            showCategoryNotice("warning", "Category name cannot be empty.");
            return;
        }

        setCategoryBusy(true);
        try {
            const res = await updateGalleryCategory(catId, trimmed);
            showCategoryNotice("success", res.message || "Category updated.");
            setEditingCategoryId(null);
            setEditingCategoryName("");
            await loadGalleryAndCategories();
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to update category.";
            showCategoryNotice("danger", msg);
        } finally {
            setCategoryBusy(false);
        }
    };

    const handleRequestDeleteCategory = async (cat) => {
        if (cat.photoCount > 0) {
            const fallbackTarget = categories.find((c) => c._id !== cat._id);
            setReassignState({
                categoryId: cat._id,
                categoryName: cat.name,
                assignedCount: cat.photoCount,
                targetCategory: fallbackTarget ? fallbackTarget.name : "",
            });
            return;
        }

        const confirmed = window.confirm(
            `Delete unused category "${cat.name}"?`
        );
        if (!confirmed) return;

        setCategoryBusy(true);
        try {
            const res = await deleteGalleryCategory(cat._id);
            showCategoryNotice("success", res.message || "Category deleted.");
            await loadGalleryAndCategories();
        } catch (err) {
            const errData = err.response?.data;
            if (err.response?.status === 409 && errData?.requiresReassignment) {
                const fallbackTarget = categories.find((c) => c._id !== cat._id);
                setReassignState({
                    categoryId: cat._id,
                    categoryName: cat.name,
                    assignedCount: errData.assignedCount || 1,
                    targetCategory: fallbackTarget ? fallbackTarget.name : "",
                });
            } else {
                showCategoryNotice(
                    "danger",
                    errData?.message || "Failed to delete category."
                );
            }
        } finally {
            setCategoryBusy(false);
        }
    };

    const handleConfirmReassignAndDelete = async () => {
        if (!reassignState || !reassignState.targetCategory) {
            showCategoryNotice("warning", "Please select a category to reassign photos to.");
            return;
        }

        setCategoryBusy(true);
        try {
            const res = await deleteGalleryCategory(
                reassignState.categoryId,
                reassignState.targetCategory
            );
            showCategoryNotice("success", res.message || "Photos reassigned and category deleted.");
            setReassignState(null);
            await loadGalleryAndCategories();
        } catch (err) {
            showCategoryNotice(
                "danger",
                err.response?.data?.message || "Failed to reassign and delete category."
            );
        } finally {
            setCategoryBusy(false);
        }
    };

    // Build category options for the photo upload/edit select
    // Includes live DB categories + preserves an item's legacy category if editing one not in list
    const formCategoryOptions = useMemo(() => {
        const names = categories.map((c) => c.name);
        if (
            form.category &&
            !names.some((n) => n.toLowerCase() === form.category.toLowerCase())
        ) {
            return [form.category, ...names];
        }
        return names;
    }, [categories, form.category]);

    const adminFilterOptions = useMemo(() => {
        const names = categories.map((c) => c.name);
        const seen = new Set(names.map((n) => n.toLowerCase()));
        gallery.forEach((item) => {
            const cat = (item.category || "").trim();
            if (cat && !seen.has(cat.toLowerCase())) {
                seen.add(cat.toLowerCase());
                names.push(cat);
            }
        });
        return names;
    }, [categories, gallery]);

    // Filter displayed admin gallery items locally for quick management
    const filteredAdminGallery = useMemo(() => {
        return gallery.filter((item) => {
            if (
                adminFilterCategory !== "All" &&
                (item.category || "").toLowerCase() !== adminFilterCategory.toLowerCase()
            ) {
                return false;
            }
            if (adminSearch.trim()) {
                const q = adminSearch.trim().toLowerCase();
                const haystack = [
                    item.title,
                    item.category,
                    item.eventName,
                    item.location,
                    item.description,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                if (!haystack.includes(q)) return false;
            }
            return true;
        });
    }, [gallery, adminFilterCategory, adminSearch]);

    const formatDateShort = (dateVal) => {
        if (!dateVal) return "";
        const parsed = new Date(dateVal);
        if (Number.isNaN(parsed.getTime())) return "";
        return parsed.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
    };

    return (
        <div className="container py-5">
            {/* ================= HEADER ================= */}
            <div className="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-3">
                <div>
                    <div className="d-flex align-items-center gap-2 mb-1">
                        <Link to="/admin/dashboard" className="btn btn-sm btn-outline-dark">
                            <i className="bi bi-arrow-left me-1" aria-hidden="true"></i>
                            Back to Dashboard
                        </Link>
                        <h2 className="fw-bold mb-0">Gallery & Category Management</h2>
                    </div>
                    <p className="text-muted mb-0">
                        Upload photos, manage rich event metadata, mark Featured/Popular shots, and organize portfolio categories.
                    </p>
                </div>

                <div className="d-flex gap-2">
                    <Link to="/gallery" target="_blank" className="btn btn-outline-primary">
                        <i className="bi bi-box-arrow-up-right me-1"></i> View Live Gallery
                    </Link>
                    <button type="button" className="btn btn-secondary" onClick={resetForm}>
                        Clear Form
                    </button>
                </div>
            </div>

            {/* ================= STATUS NOTIFICATION ================= */}
            {statusMessage.text && (
                <div
                    className={`alert alert-${statusMessage.type} alert-dismissible fade show mb-4 d-flex align-items-center justify-content-between flex-wrap gap-2`}
                    role="alert"
                >
                    <span>{statusMessage.text}</span>
                    <div className="d-flex align-items-center gap-2">
                        {sessionExpired && (
                            <Link
                                to="/admin/login"
                                state={{ from: "/admin/gallery" }}
                                className="btn btn-sm btn-dark"
                            >
                                Log In Again
                            </Link>
                        )}
                        <button
                            type="button"
                            className="btn-close position-static"
                            aria-label="Close"
                            onClick={() => setStatusMessage({ type: "", text: "" })}
                        ></button>
                    </div>
                </div>
            )}

            {/* ================= PHOTO UPLOAD / EDIT FORM CARD ================= */}
            <div className="card shadow-sm mb-5 border-0">
                <div className="card-body p-4">
                    <div className="d-flex justify-content-between align-items-center mb-4">
                        <h4 className="fw-bold mb-0">
                            {editingId ? "Edit Gallery Item" : "Add New Gallery Image"}
                        </h4>
                        {editingId && (
                            <span className="badge bg-warning text-dark px-3 py-2">
                                Editing Existing Item
                            </span>
                        )}
                    </div>

                    <form onSubmit={handleSubmit}>
                        <div className="row g-3">
                            {/* Title */}
                            <div className="col-md-6">
                                <label className="form-label fw-semibold" htmlFor="galleryTitle">
                                    Photo Title <span className="text-danger">*</span>
                                </label>
                                <input
                                    id="galleryTitle"
                                    type="text"
                                    name="title"
                                    className="form-control"
                                    placeholder="e.g. Royal Wedding Reception"
                                    value={form.title}
                                    onChange={handleChange}
                                    required
                                    disabled={submitting}
                                />
                            </div>

                            {/* Category Select (from MongoDB) */}
                            <div className="col-md-6">
                                <label className="form-label fw-semibold" htmlFor="galleryCategory">
                                    Photography Category <span className="text-danger">*</span>
                                </label>
                                <select
                                    id="galleryCategory"
                                    name="category"
                                    className="form-select"
                                    value={form.category}
                                    onChange={handleChange}
                                    required
                                    disabled={submitting || categoriesLoading}
                                >
                                    <option value="">
                                        {categoriesLoading
                                            ? "Loading categories..."
                                            : "Select Category"}
                                    </option>
                                    {formCategoryOptions.map((catName) => (
                                        <option key={catName} value={catName}>
                                            {catName}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Event Name */}
                            <div className="col-md-4">
                                <label className="form-label fw-semibold" htmlFor="galleryEventName">
                                    Event Name
                                </label>
                                <input
                                    id="galleryEventName"
                                    type="text"
                                    name="eventName"
                                    className="form-control"
                                    placeholder="e.g. Karthik & Priya Wedding"
                                    value={form.eventName}
                                    onChange={handleChange}
                                    disabled={submitting}
                                />
                            </div>

                            {/* Event Location */}
                            <div className="col-md-4">
                                <label className="form-label fw-semibold" htmlFor="galleryLocation">
                                    Event Location
                                </label>
                                <input
                                    id="galleryLocation"
                                    type="text"
                                    name="location"
                                    className="form-control"
                                    placeholder="e.g. Chennai, Mahabalipuram"
                                    value={form.location}
                                    onChange={handleChange}
                                    disabled={submitting}
                                />
                            </div>

                            {/* Event Date */}
                            <div className="col-md-2">
                                <label className="form-label fw-semibold" htmlFor="galleryEventDate">
                                    Event Date
                                </label>
                                <input
                                    id="galleryEventDate"
                                    type="date"
                                    name="eventDate"
                                    className="form-control"
                                    value={form.eventDate}
                                    onChange={handleChange}
                                    disabled={submitting}
                                />
                            </div>

                            {/* Event Type */}
                            <div className="col-md-2">
                                <label className="form-label fw-semibold" htmlFor="galleryEventType">
                                    Event Type
                                </label>
                                <select
                                    id="galleryEventType"
                                    name="eventType"
                                    className="form-select"
                                    value={form.eventType}
                                    onChange={handleChange}
                                    disabled={submitting}
                                >
                                    <option value="">Unspecified</option>
                                    <option value="Outdoor">Outdoor</option>
                                    <option value="Indoor">Indoor</option>
                                </select>
                            </div>

                            {/* Featured & Popular Toggles */}
                            <div className="col-12">
                                <div className="d-flex flex-wrap gap-4 p-3 rounded bg-light border">
                                    <div className="form-check form-switch">
                                        <input
                                            className="form-check-input"
                                            type="checkbox"
                                            role="switch"
                                            id="galleryIsFeatured"
                                            name="isFeatured"
                                            checked={form.isFeatured}
                                            onChange={handleChange}
                                            disabled={submitting}
                                        />
                                        <label
                                            className="form-check-label fw-semibold"
                                            htmlFor="galleryIsFeatured"
                                        >
                                            <i className="bi bi-star-fill text-warning me-1"></i>
                                            Mark as Featured Photo
                                        </label>
                                    </div>

                                    <div className="form-check form-switch">
                                        <input
                                            className="form-check-input"
                                            type="checkbox"
                                            role="switch"
                                            id="galleryIsPopular"
                                            name="isPopular"
                                            checked={form.isPopular}
                                            onChange={handleChange}
                                            disabled={submitting}
                                        />
                                        <label
                                            className="form-check-label fw-semibold"
                                            htmlFor="galleryIsPopular"
                                        >
                                            <i className="bi bi-fire text-danger me-1"></i>
                                            Mark as Popular Photo
                                        </label>
                                    </div>
                                </div>
                            </div>

                            {/* Image Input */}
                            <div className="col-12">
                                <label className="form-label fw-semibold" htmlFor="galleryImage">
                                    {editingId ? "Replace Image (Optional)" : "Photo File"}
                                    {!editingId && <span className="text-danger"> *</span>}
                                </label>
                                <input
                                    id="galleryImage"
                                    type="file"
                                    className="form-control"
                                    accept="image/jpeg,image/png,image/webp,image/jpg,image/gif"
                                    onChange={handleImageChange}
                                    disabled={submitting}
                                />
                                <small className="text-muted d-block mt-1">
                                    {editingId
                                        ? "Leave empty to keep current image intact. Select a new file if you want to replace it."
                                        : "Supported formats: JPG, JPEG, PNG, WEBP, GIF (max 15MB)."}
                                </small>
                            </div>

                            {/* Image Preview Card */}
                            {preview && (
                                <div className="col-12">
                                    <label className="form-label fw-semibold">
                                        {image
                                            ? "New Image Preview (Will be uploaded)"
                                            : "Current Saved Image"}
                                    </label>
                                    <div className="d-flex align-items-center gap-3 p-3 bg-light rounded border">
                                        <img
                                            src={preview}
                                            alt="Preview"
                                            style={{
                                                width: "180px",
                                                height: "120px",
                                                objectFit: "cover",
                                                borderRadius: "8px",
                                            }}
                                            onError={(e) => {
                                                e.currentTarget.onerror = null;
                                                e.currentTarget.src = NEUTRAL_PLACEHOLDER_IMAGE;
                                            }}
                                        />
                                        <div>
                                            <span
                                                className={`badge ${
                                                    image ? "bg-success" : "bg-primary"
                                                } mb-2`}
                                            >
                                                {image ? "New File Selected" : "Current Stored Image"}
                                            </span>
                                            <p className="text-muted small mb-0">
                                                {image
                                                    ? `Ready to upload: ${image.name} (${(image.size / 1024).toFixed(1)} KB)`
                                                    : "This photo is currently active in the database."}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Description */}
                            <div className="col-12">
                                <label className="form-label fw-semibold" htmlFor="galleryDescription">
                                    Description (Optional)
                                </label>
                                <textarea
                                    id="galleryDescription"
                                    name="description"
                                    className="form-control"
                                    rows="3"
                                    placeholder="Enter caption or story behind this photograph..."
                                    value={form.description}
                                    onChange={handleChange}
                                    disabled={submitting}
                                />
                            </div>
                        </div>

                        {/* Buttons */}
                        <div className="mt-4 d-flex align-items-center gap-2">
                            <button
                                type="submit"
                                className="btn btn-dark d-flex align-items-center gap-2"
                                disabled={submitting}
                            >
                                {submitting && (
                                    <span
                                        className="spinner-border spinner-border-sm"
                                        role="status"
                                        aria-hidden="true"
                                    ></span>
                                )}
                                {submitting
                                    ? "Uploading & Saving..."
                                    : editingId
                                    ? "Update Gallery Photo"
                                    : "Upload to Gallery"}
                            </button>

                            {editingId && (
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary"
                                    onClick={resetForm}
                                    disabled={submitting}
                                >
                                    Cancel Edit
                                </button>
                            )}
                        </div>
                    </form>
                </div>
            </div>

            {/* ================= CATEGORY MANAGEMENT SECTION ================= */}
            <div className="card shadow-sm mb-5 border-0">
                <div className="card-body p-4">
                    <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                        <div>
                            <h4 className="fw-bold mb-1">Photography Category Management</h4>
                            <p className="text-muted small mb-0">
                                Add, rename, or safely delete categories. Categories with assigned photos require reassignment before deletion.
                            </p>
                        </div>
                        <span className="badge bg-dark px-3 py-2">
                            {categories.length} Categories
                        </span>
                    </div>

                    {categoryNotice.text && (
                        <div
                            className={`alert alert-${categoryNotice.type} alert-dismissible fade show`}
                            role="alert"
                        >
                            {categoryNotice.text}
                            <button
                                type="button"
                                className="btn-close"
                                aria-label="Close"
                                onClick={() => setCategoryNotice({ type: "", text: "" })}
                            ></button>
                        </div>
                    )}

                    {/* Add New Category Form */}
                    <form onSubmit={handleAddCategory} className="row g-2 align-items-end mb-4">
                        <div className="col-md-8 col-lg-6">
                            <label htmlFor="newCategoryInput" className="form-label fw-semibold small">
                                Add New Photography Category
                            </label>
                            <input
                                id="newCategoryInput"
                                type="text"
                                className="form-control"
                                placeholder="e.g. Haldi Photography, Destination Wedding"
                                value={newCategoryName}
                                onChange={(e) => setNewCategoryName(e.target.value)}
                                disabled={categoryBusy}
                                maxLength={80}
                            />
                        </div>
                        <div className="col-auto">
                            <button
                                type="submit"
                                className="btn btn-dark"
                                disabled={categoryBusy || !newCategoryName.trim()}
                            >
                                <i className="bi bi-plus-lg me-1"></i> Add Category
                            </button>
                        </div>
                    </form>

                    {/* Safe Reassignment Confirmation Prompt */}
                    {reassignState && (
                        <div className="alert alert-warning border mb-4" role="region" aria-label="Reassign category photos">
                            <h6 className="fw-bold mb-1">
                                <i className="bi bi-exclamation-triangle-fill me-2"></i>
                                Reassign Photos Before Deleting "{reassignState.categoryName}"
                            </h6>
                            <p className="small mb-3">
                                This category currently has <strong>{reassignState.assignedCount}</strong>{" "}
                                {reassignState.assignedCount === 1 ? "photo" : "photos"} assigned. Choose another
                                category to move those photos into before deleting "{reassignState.categoryName}".
                            </p>
                            <div className="row g-2 align-items-center">
                                <div className="col-md-5">
                                    <select
                                        className="form-select form-select-sm"
                                        aria-label="Target category for reassignment"
                                        value={reassignState.targetCategory}
                                        onChange={(e) =>
                                            setReassignState((prev) => ({
                                                ...prev,
                                                targetCategory: e.target.value,
                                            }))
                                        }
                                        disabled={categoryBusy}
                                    >
                                        <option value="">Select target category</option>
                                        {categories
                                            .filter((c) => c._id !== reassignState.categoryId)
                                            .map((c) => (
                                                <option key={c._id} value={c.name}>
                                                    {c.name}
                                                </option>
                                            ))}
                                    </select>
                                </div>
                                <div className="col-auto d-flex gap-2">
                                    <button
                                        type="button"
                                        className="btn btn-danger btn-sm"
                                        disabled={categoryBusy || !reassignState.targetCategory}
                                        onClick={handleConfirmReassignAndDelete}
                                    >
                                        Reassign & Delete
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm"
                                        disabled={categoryBusy}
                                        onClick={() => setReassignState(null)}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Category List Table */}
                    {categoriesLoading ? (
                        <p className="text-muted small mb-0">Loading categories...</p>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0">
                                <thead className="table-light">
                                    <tr>
                                        <th scope="col">Category Name</th>
                                        <th scope="col">Assigned Photos</th>
                                        <th scope="col" className="text-end">
                                            Actions
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {categories.map((cat) => {
                                        const isEditingThis = editingCategoryId === cat._id;
                                        return (
                                            <tr key={cat._id}>
                                                <td>
                                                    {isEditingThis ? (
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            aria-label={`Edit category ${cat.name}`}
                                                            value={editingCategoryName}
                                                            onChange={(e) =>
                                                                setEditingCategoryName(e.target.value)
                                                            }
                                                            disabled={categoryBusy}
                                                            maxLength={80}
                                                        />
                                                    ) : (
                                                        <span className="fw-semibold">{cat.name}</span>
                                                    )}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`badge ${
                                                            cat.photoCount > 0
                                                                ? "bg-primary-subtle text-primary border border-primary-subtle"
                                                                : "bg-secondary-subtle text-secondary"
                                                        }`}
                                                    >
                                                        {cat.photoCount || 0}{" "}
                                                        {cat.photoCount === 1 ? "photo" : "photos"}
                                                    </span>
                                                </td>
                                                <td className="text-end">
                                                    {isEditingThis ? (
                                                        <div className="d-inline-flex gap-2">
                                                            <button
                                                                type="button"
                                                                className="btn btn-success btn-sm"
                                                                disabled={categoryBusy}
                                                                onClick={() =>
                                                                    handleSaveCategoryEdit(cat._id)
                                                                }
                                                            >
                                                                Save
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-secondary btn-sm"
                                                                disabled={categoryBusy}
                                                                onClick={() => {
                                                                    setEditingCategoryId(null);
                                                                    setEditingCategoryName("");
                                                                }}
                                                            >
                                                                Cancel
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="d-inline-flex gap-2">
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-dark btn-sm"
                                                                disabled={categoryBusy}
                                                                onClick={() => {
                                                                    setEditingCategoryId(cat._id);
                                                                    setEditingCategoryName(cat.name);
                                                                }}
                                                            >
                                                                Rename
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm"
                                                                disabled={
                                                                    categoryBusy ||
                                                                    categories.length <= 1
                                                                }
                                                                onClick={() =>
                                                                    handleRequestDeleteCategory(cat)
                                                                }
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* ================= EXISTING GALLERY ================= */}
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">
                <div className="d-flex align-items-center gap-2">
                    <h4 className="fw-bold mb-0">Current Gallery Images</h4>
                    <span className="badge bg-dark px-3 py-2">
                        {filteredAdminGallery.length} / {gallery.length} Photos
                    </span>
                </div>

                {/* Quick Admin Search & Category Filter */}
                <div className="d-flex flex-wrap gap-2">
                    <input
                        type="search"
                        className="form-control form-control-sm"
                        style={{ width: "220px" }}
                        placeholder="Filter by title, event, location..."
                        aria-label="Filter admin gallery photos"
                        value={adminSearch}
                        onChange={(e) => setAdminSearch(e.target.value)}
                    />
                    <select
                        className="form-select form-select-sm"
                        style={{ width: "210px" }}
                        aria-label="Filter admin gallery by category"
                        value={adminFilterCategory}
                        onChange={(e) => setAdminFilterCategory(e.target.value)}
                    >
                        <option value="All">All Categories</option>
                        {adminFilterOptions.map((catName) => (
                            <option key={catName} value={catName}>
                                {catName}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {loading ? (
                <div className="text-center py-5">
                    <div className="spinner-border text-danger" role="status">
                        <span className="visually-hidden">Loading...</span>
                    </div>
                    <p className="mt-3 text-muted">Loading gallery photos...</p>
                </div>
            ) : gallery.length === 0 ? (
                <div className="alert alert-info py-4 text-center">
                    <i className="bi bi-info-circle me-2 fs-5"></i>
                    <strong>No photos in gallery.</strong> Use the form above to upload images to display on your portfolio.
                </div>
            ) : filteredAdminGallery.length === 0 ? (
                <div className="alert alert-light border py-4 text-center">
                    <p className="mb-2 text-muted">No photos match the current admin filter.</p>
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-dark"
                        onClick={() => {
                            setAdminSearch("");
                            setAdminFilterCategory("All");
                        }}
                    >
                        Reset Filter
                    </button>
                </div>
            ) : (
                <div className="row g-4">
                    {filteredAdminGallery.map((item) => {
                        const imgUrl = resolveImageUrl(item.imageUrl || item.image);

                        return (
                            <div className="col-md-6 col-lg-4" key={item._id}>
                                <div className="card h-100 shadow-sm border-0">
                                    {imgUrl ? (
                                        <img
                                            src={imgUrl}
                                            className="card-img-top"
                                            alt={item.title}
                                            loading="lazy"
                                            style={{
                                                height: "240px",
                                                objectFit: "cover",
                                            }}
                                            onError={(e) => {
                                                e.currentTarget.onerror = null;
                                                e.currentTarget.src = NEUTRAL_PLACEHOLDER_IMAGE;
                                            }}
                                        />
                                    ) : (
                                        <div
                                            className="bg-light d-flex align-items-center justify-content-center text-muted"
                                            style={{ height: "240px" }}
                                        >
                                            No Image Available
                                        </div>
                                    )}

                                    <div className="card-body">
                                        <div className="d-flex justify-content-between align-items-start flex-wrap gap-1 mb-2">
                                            <span className="badge bg-dark">{item.category}</span>
                                            <div className="d-flex flex-wrap gap-1">
                                                {item.isFeatured && (
                                                    <span className="badge bg-warning text-dark">
                                                        Featured
                                                    </span>
                                                )}
                                                {item.isPopular && (
                                                    <span className="badge bg-danger">Popular</span>
                                                )}
                                                {item.publicId && (
                                                    <span
                                                        className="badge bg-success-subtle text-success border border-success-subtle"
                                                        title="Stored permanently in Cloudinary"
                                                    >
                                                        Cloud
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <h5 className="fw-bold mb-1">{item.title}</h5>

                                        {(item.eventName ||
                                            item.location ||
                                            item.eventDate ||
                                            item.eventType) && (
                                            <div className="small text-muted mb-2 d-flex flex-wrap gap-2">
                                                {item.eventName && (
                                                    <span>
                                                        <i className="bi bi-calendar-event me-1"></i>
                                                        {item.eventName}
                                                    </span>
                                                )}
                                                {item.location && (
                                                    <span>
                                                        <i className="bi bi-geo-alt me-1"></i>
                                                        {item.location}
                                                    </span>
                                                )}
                                                {item.eventDate && (
                                                    <span>
                                                        <i className="bi bi-clock me-1"></i>
                                                        {formatDateShort(item.eventDate)}
                                                    </span>
                                                )}
                                                {item.eventType && (
                                                    <span className="badge bg-light text-dark border">
                                                        {item.eventType}
                                                    </span>
                                                )}
                                            </div>
                                        )}

                                        {item.description && (
                                            <p className="text-muted small mb-1">{item.description}</p>
                                        )}

                                        <div className="small text-secondary mt-2">
                                            <i className="bi bi-eye me-1"></i>
                                            {item.viewCount || 0} views
                                        </div>
                                    </div>

                                    <div className="card-footer bg-white border-0 d-flex gap-2">
                                        <button
                                            type="button"
                                            className="btn btn-outline-dark btn-sm"
                                            onClick={() => handleEdit(item)}
                                            disabled={submitting || deletingId === item._id}
                                        >
                                            Edit
                                        </button>

                                        <button
                                            type="button"
                                            className="btn btn-outline-danger btn-sm d-flex align-items-center gap-1"
                                            onClick={() => handleDelete(item._id, item.title)}
                                            disabled={submitting || deletingId === item._id}
                                        >
                                            {deletingId === item._id && (
                                                <span
                                                    className="spinner-border spinner-border-sm"
                                                    role="status"
                                                    aria-hidden="true"
                                                ></span>
                                            )}
                                            {deletingId === item._id ? "Deleting..." : "Delete"}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default GalleryManagement;
