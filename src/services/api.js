import axios from "axios";

// ================= JWT SESSION HELPERS =================
export const decodeJwtPayload = (token) => {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    try {
        const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64.padEnd(
            base64.length + ((4 - (base64.length % 4)) % 4),
            "="
        );
        return JSON.parse(atob(padded));
    } catch {
        return null;
    }
};

export const isJwtExpired = (token) => {
    const payload = decodeJwtPayload(token);
    if (!payload) return true;
    if (typeof payload.exp === "number") {
        return payload.exp * 1000 <= Date.now();
    }
    return false;
};

// ================= BASE API URL =================
// Vite provides environment variables with import.meta.env
// We strip any trailing slashes to prevent double slashes (e.g. https://domain.com//api)
const rawApiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000";
export const API_URL = rawApiUrl.replace(/\/+$/, "");

// ================= CENTRALIZED AXIOS INSTANCE =================
export const api = axios.create({
    baseURL: API_URL,
    headers: {
        "Content-Type": "application/json",
    },
});

// Request Interceptor: Attach JWT Token from localStorage if present
api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem("token");
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response Interceptor: Standardized error parsing
api.interceptors.response.use(
    (response) => response,
    (error) => {
        // If 401 Unauthorized occurs on protected routes
        if (error.response && error.response.status === 401) {
            console.warn("Session expired or unauthorized request");
        }
        return Promise.reject(error);
    }
);

// ================= TRANSIENT RETRY HELPER =================
const isTransientError = (err) => {
    if (!err) return false;
    if (err.name === "CanceledError" || err.name === "AbortError" || err.code === "ERR_CANCELED") {
        return false;
    }
    const status = err.response?.status;
    if (status && status >= 400 && status < 500) {
        return false;
    }
    return (
        !err.response ||
        err.code === "ECONNABORTED" ||
        err.code === "ERR_NETWORK" ||
        (status >= 500 && status <= 504)
    );
};

export const withTransientRetry = async (
    requestFn,
    { retries = 1, delayMs = 350, signal } = {}
) => {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        if (signal?.aborted) {
            throw new DOMException("Aborted", "AbortError");
        }
        try {
            return await requestFn();
        } catch (err) {
            lastError = err;
            if (attempt >= retries || !isTransientError(err) || signal?.aborted) {
                throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
    throw lastError;
};

// ================= GALLERY & PACKAGE API HELPERS =================
export const fetchGalleryPhotos = async (params = {}, signal) => {
    const cleanParams = {};
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        if (key !== "search" && key !== "q" && value === "All") return;
        cleanParams[key] = value;
    });

    return withTransientRetry(
        async () => {
            const response = await api.get("/api/gallery", {
                params: cleanParams,
                signal,
                timeout: 8000,
            });
            return response.data;
        },
        { retries: 1, delayMs: 300, signal }
    );
};

export const fetchGalleryFilters = async (signal) => {
    return withTransientRetry(
        async () => {
            const response = await api.get("/api/gallery/filters", {
                signal,
                timeout: 8000,
            });
            return response.data;
        },
        { retries: 1, delayMs: 300, signal }
    );
};

const PACKAGE_CACHE_TTL_MS = 20000;
let packagesListCache = { expiresAt: 0, data: null };
const packageItemCache = new Map();
let packagesListInFlight = null;
const packageDetailInFlight = new Map();

const cachePackageEntry = (pkg, expiresAt) => {
    if (!pkg || typeof pkg !== "object") return;
    if (pkg.packageId) {
        packageItemCache.set(String(pkg.packageId), { expiresAt, data: pkg });
    }
    if (pkg._id) {
        packageItemCache.set(String(pkg._id), { expiresAt, data: pkg });
    }
};

export const getCachedPackagesList = () => {
    if (packagesListCache.data && packagesListCache.expiresAt > Date.now()) {
        return packagesListCache.data;
    }
    return null;
};

export const getCachedPackage = (packageId) => {
    if (!packageId) return null;
    const key = String(packageId);
    const now = Date.now();
    const direct = packageItemCache.get(key);
    if (direct && direct.expiresAt > now) {
        return direct.data;
    }
    if (packagesListCache.data && packagesListCache.expiresAt > now) {
        const match = packagesListCache.data.find(
            (item) => item.packageId === key || String(item._id) === key
        );
        if (match) {
            cachePackageEntry(match, packagesListCache.expiresAt);
            return match;
        }
    }
    return null;
};

export const seedPackageCache = (pkg) => {
    if (!pkg || typeof pkg !== "object") return;
    cachePackageEntry(pkg, Date.now() + PACKAGE_CACHE_TTL_MS);
};

export const invalidatePackagesCache = () => {
    packagesListCache = { expiresAt: 0, data: null };
    packageItemCache.clear();
    packagesListInFlight = null;
    packageDetailInFlight.clear();
};

export const fetchPackages = async (signal, { force = false } = {}) => {
    if (!force) {
        const cached = getCachedPackagesList();
        if (cached) {
            return { success: true, packages: cached, fromCache: true };
        }
    }

    if (packagesListInFlight) {
        return packagesListInFlight;
    }

    packagesListInFlight = withTransientRetry(
        async () => {
            const response = await api.get("/api/packages", {
                timeout: 8000,
            });
            const data = response.data;
            if (data?.success && Array.isArray(data.packages)) {
                const expiresAt = Date.now() + PACKAGE_CACHE_TTL_MS;
                packagesListCache = { expiresAt, data: data.packages };
                data.packages.forEach((pkg) => cachePackageEntry(pkg, expiresAt));
            }
            return data;
        },
        { retries: 1, delayMs: 300 }
    ).finally(() => {
        packagesListInFlight = null;
    });

    return packagesListInFlight;
};

export const fetchPackageById = async (packageId, _signal, { force = false } = {}) => {
    if (!packageId) {
        return { success: false, message: "Package ID is required" };
    }
    const key = String(packageId);

    if (!force) {
        const cached = getCachedPackage(key);
        if (cached) {
            return { success: true, package: cached, fromCache: true };
        }
    }

    if (packageDetailInFlight.has(key)) {
        return packageDetailInFlight.get(key);
    }

    const requestPromise = withTransientRetry(
        async () => {
            const response = await api.get(`/api/packages/${encodeURIComponent(key)}`, {
                timeout: 8000,
            });
            const data = response.data;
            if (data?.success && data.package) {
                cachePackageEntry(data.package, Date.now() + PACKAGE_CACHE_TTL_MS);
            }
            return data;
        },
        { retries: 1, delayMs: 300 }
    ).finally(() => {
        packageDetailInFlight.delete(key);
    });

    packageDetailInFlight.set(key, requestPromise);
    return requestPromise;
};

export const fetchGalleryCategories = async (signal) => {
    const response = await api.get("/api/gallery/categories", {
        signal,
        timeout: 10000,
    });
    return response.data;
};

export const fetchGalleryLocations = async (signal) => {
    const response = await api.get("/api/gallery/locations", {
        signal,
        timeout: 10000,
    });
    return response.data;
};

export const recordGalleryPhotoView = async (id) => {
    if (!id) return null;
    const response = await api.post(`/api/gallery/${id}/view`);
    return response.data;
};

export const createGalleryCategory = async (name) => {
    const response = await api.post("/api/gallery/categories", { name });
    return response.data;
};

export const updateGalleryCategory = async (id, name) => {
    const response = await api.put(`/api/gallery/categories/${id}`, { name });
    return response.data;
};

export const deleteGalleryCategory = async (id, reassignTo) => {
    const response = await api.delete(`/api/gallery/categories/${id}`, {
        data: reassignTo ? { reassignTo } : undefined,
        params: reassignTo ? { reassignTo } : undefined,
    });
    return response.data;
};

// ================= BOOKING CALENDAR & BOOKING API HELPERS =================
export const fetchBookingAvailability = async (month, signal) => {
    return withTransientRetry(
        async () => {
            const response = await api.get("/api/bookings/availability", {
                params: month ? { month } : undefined,
                signal,
                timeout: 8000,
            });
            return response.data;
        },
        { retries: 1, delayMs: 300, signal }
    );
};

export const createBookingApi = async (payload) => {
    const response = await api.post("/api/bookings", payload, {
        timeout: 12000,
    });
    return response.data;
};

export const fetchAdminBookingCalendar = async (month, signal) => {
    return withTransientRetry(
        async () => {
            const response = await api.get("/api/bookings/calendar-admin", {
                params: month ? { month } : undefined,
                signal,
                timeout: 10000,
            });
            return response.data;
        },
        { retries: 1, delayMs: 300, signal }
    );
};

export const blockCalendarDateApi = async ({ date, note }) => {
    const response = await api.post("/api/bookings/blocked-dates", { date, note });
    return response.data;
};

export const unblockCalendarDateApi = async (dateKey) => {
    const response = await api.delete(`/api/bookings/blocked-dates/${encodeURIComponent(dateKey)}`);
    return response.data;
};

export const updateBookingSettingsApi = async (settingsOrMax) => {
    const payload =
        typeof settingsOrMax === "object" && settingsOrMax !== null
            ? settingsOrMax
            : { maxBookingsPerDay: settingsOrMax };
    const response = await api.put("/api/bookings/settings", payload);
    return response.data;
};

export const updateBookingTimesApi = async (id, { eventDate, eventTime, eventEndTime }) => {
    const response = await api.put(`/api/bookings/${id}/times`, {
        eventDate,
        eventTime,
        eventEndTime,
    });
    return response.data;
};

export const updateBookingStatusApi = async (id, status, extra = {}) => {
    const response = await api.put(`/api/bookings/${id}/status`, {
        status,
        ...extra,
    });
    return response.data;
};

// ================= CUSTOMER REVIEWS API HELPERS =================
export const fetchPublicReviews = async (params = {}, signal) => {
    const cleanParams = {};
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        cleanParams[key] = value;
    });

    return withTransientRetry(
        async () => {
            const response = await api.get("/api/reviews", {
                params: cleanParams,
                signal,
                timeout: 8000,
            });
            return response.data;
        },
        { retries: 1, delayMs: 300, signal }
    );
};

export const fetchEligibleReviewBookings = async (signal) => {
    const response = await api.get("/api/reviews/eligible-bookings", {
        signal,
        timeout: 8000,
    });
    return response.data;
};

export const fetchMyReviews = async (signal) => {
    const response = await api.get("/api/reviews/my-reviews", {
        signal,
        timeout: 8000,
    });
    return response.data;
};

export const submitReviewApi = async ({ bookingId, rating, reviewText }) => {
    const response = await api.post(
        "/api/reviews",
        { bookingId, rating, reviewText },
        { timeout: 10000 }
    );
    return response.data;
};

export const fetchAdminReviews = async (params = {}, signal) => {
    const response = await api.get("/api/reviews/admin", {
        params,
        signal,
        timeout: 10000,
    });
    return response.data;
};

export const deleteReviewApi = async (id) => {
    const response = await api.delete(`/api/reviews/${id}`);
    return response.data;
};

// ================= NEUTRAL IMAGE PLACEHOLDER =================
// A clean, neutral SVG placeholder for when images fail to load or are missing.
// Never uses the hero banner or any other page-specific asset.
export const NEUTRAL_PLACEHOLDER_IMAGE =
    "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20600%20400%22%20width%3D%22600%22%20height%3D%22400%22%3E%3Crect%20width%3D%22600%22%20height%3D%22400%22%20fill%3D%22%23262626%22%2F%3E%3Cpath%20d%3D%22M210%20140h35l20-30h70l20%2030h35c16.5%200%2030%2013.5%2030%2030v110c0%2016.5-13.5%2030-30%2030H210c-16.5%200-30-13.5-30-30V170c0-16.5%2013.5-30%2030-30z%22%20fill%3D%22none%22%20stroke%3D%22%23666666%22%20stroke-width%3D%228%22%2F%3E%3Ccircle%20cx%3D%22300%22%20cy%3D%22205%22%20r%3D%2245%22%20fill%3D%22none%22%20stroke%3D%22%23666666%22%20stroke-width%3D%228%22%2F%3E%3Ctext%20x%3D%22300%22%20y%3D%22320%22%20text-anchor%3D%22middle%22%20fill%3D%22%23888888%22%20font-family%3D%22system-ui%2C%20sans-serif%22%20font-size%3D%2218%22%20letter-spacing%3D%221%22%3EIMAGE%20UNAVAILABLE%3C%2Ftext%3E%3C%2Fsvg%3E";

// ================= IMAGE URL HELPER =================
// Ensures frontend static assets (/images/...) stay local to Vercel/Vite
// and backend uploads (/uploads/...) resolve through backend API_URL
const safeEncodeUri = (url) => {
    try {
        return encodeURI(decodeURI(url));
    } catch {
        return encodeURI(url);
    }
};

export const resolveImageUrl = (imagePath) => {
    if (!imagePath || typeof imagePath !== "string") return "";

    // If it's already a data URL or blob URL
    if (imagePath.startsWith("data:") || imagePath.startsWith("blob:")) {
        return imagePath;
    }

    // Normalize Windows backslashes
    let path = imagePath.trim().replace(/\\/g, "/");

    // Strip hardcoded localhost / 127.0.0.1 development base URLs if stored in DB
    path = path.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/, "");

    // If it's an external absolute URL (Cloudinary, AWS S3, etc.)
    if (path.startsWith("http://") || path.startsWith("https://")) {
        return safeEncodeUri(path);
    }

    // If it's a frontend static asset inside public/images
    if (path.startsWith("/images/") || path.startsWith("images/")) {
        const normalized = path.startsWith("/") ? path : `/${path}`;
        return safeEncodeUri(normalized);
    }

    // If it's a backend upload inside uploads/
    if (path.startsWith("/uploads/") || path.startsWith("uploads/")) {
        const normalized = path.startsWith("/") ? path : `/${path}`;
        return safeEncodeUri(`${API_URL}${normalized}`);
    }

    // If it has a leading slash
    if (path.startsWith("/")) {
        return safeEncodeUri(`${API_URL}${path}`);
    }

    // Fallback: assume raw uploaded filename
    return safeEncodeUri(`${API_URL}/uploads/${path}`);
};

export const getOptimizedImageUrl = (
    imagePath,
    { width = 1080, quality = "auto:good" } = {}
) => {
    const resolved = resolveImageUrl(imagePath);
    if (!resolved) return "";

    // If full original resolution is explicitly requested (width === null), return original URL
    if (width === null && quality === "original") {
        return resolved;
    }

    // Inject Cloudinary responsive delivery transforms for non-destructive WebP/AVIF & sizing
    if (resolved.includes("res.cloudinary.com") && resolved.includes("/upload/")) {
        const [prefix, rest] = resolved.split("/upload/");
        if (rest && !/^(f_|q_|w_|c_|dpr_)/.test(rest)) {
            const transforms = width
                ? `f_auto,q_${quality},w_${width},c_limit`
                : `f_auto,q_${quality}`;
            return `${prefix}/upload/${transforms}/${rest}`;
        }
    }

    // Adjust width query param on local binary image endpoints if requested
    if (
        (resolved.includes("/api/gallery/") || resolved.includes("/api/packages/")) &&
        resolved.includes("/image")
    ) {
        try {
            const parsedUrl = new URL(resolved);
            if (width) {
                parsedUrl.searchParams.set("w", String(width));
            } else {
                parsedUrl.searchParams.delete("w");
            }
            return parsedUrl.toString();
        } catch {
            return resolved;
        }
    }

    return resolved;
};

export const appendRetryQueryParam = (url, retryAttempt) => {
    if (!url || !retryAttempt || url.startsWith("data:") || url.startsWith("blob:")) {
        return url;
    }
    try {
        const parsed = new URL(url, window.location.origin);
        parsed.searchParams.set("_retry", String(retryAttempt));
        return parsed.toString();
    } catch {
        const sep = url.includes("?") ? "&" : "?";
        return `${url}${sep}_retry=${retryAttempt}`;
    }
};

export const getImageUrl = resolveImageUrl;

// ================= RAZORPAY PAYMENT API HELPERS =================
export const createPaymentOrderApi = async ({
    bookingId,
    paymentType = "Full",
    customAmount = null,
}) => {
    const response = await api.post("/api/payments/create-order", {
        bookingId,
        paymentType,
        ...(customAmount !== null && customAmount !== undefined ? { customAmount } : {}),
    });
    return response.data;
};

export const verifyPaymentApi = async ({
    bookingId,
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
}) => {
    const response = await api.post("/api/payments/verify-payment", {
        bookingId,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
    });
    return response.data;
};

export const markPaymentFailedApi = async ({
    bookingId,
    razorpay_order_id,
    reason,
    cancelled = false,
}) => {
    const response = await api.post("/api/payments/mark-failed", {
        bookingId,
        razorpay_order_id,
        reason,
        cancelled,
    });
    return response.data;
};

export const fetchMyPaymentsApi = async () => {
    const response = await api.get("/api/payments/my-payments");
    return response.data;
};

export const fetchBookingPaymentsApi = async (bookingId) => {
    const response = await api.get(`/api/payments/booking/${bookingId}`);
    return response.data;
};

export const fetchAdminPaymentsApi = async (params = {}) => {
    const response = await api.get("/api/payments/admin", { params });
    return response.data;
};

// ================= INVOICE & RECEIPT API HELPERS =================
export const fetchMyInvoicesApi = async () => {
    const response = await api.get("/api/invoices/my-invoices");
    return response.data;
};

export const fetchAdminInvoicesApi = async (params = {}) => {
    const response = await api.get("/api/invoices/admin", { params });
    return response.data;
};

export const downloadInvoicePdfApi = async (invoiceId, filename = "invoice.pdf") => {
    const response = await api.get(`/api/invoices/${invoiceId}/download`, {
        responseType: "blob",
        timeout: 30000,
    });
    const blob = new Blob([response.data], { type: "application/pdf" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

export const issueRefundCreditNoteApi = async (bookingId, payload) => {
    const response = await api.post(`/api/invoices/booking/${bookingId}/refund-note`, payload);
    return response.data;
};

// ================= NOTIFICATION, REMINDER & EMAIL MONITORING HELPERS =================
export const fetchMyNotificationsApi = async () => {
    const response = await api.get("/api/notifications/my-notifications");
    return response.data;
};

export const fetchAdminRemindersApi = async (params = {}) => {
    const response = await api.get("/api/notifications/admin/reminders", { params });
    return response.data;
};

export const triggerDueRemindersApi = async () => {
    const response = await api.post("/api/notifications/admin/reminders/run");
    return response.data;
};

export const fetchAdminWhatsAppLogsApi = async (params = {}) => {
    const response = await api.get("/api/notifications/admin/whatsapp", { params });
    return response.data;
};

export const fetchAdminEmailLogsApi = async (params = {}) => {
    const response = await api.get("/api/notifications/admin/emails", { params });
    return response.data;
};

export const retryFailedEmailApi = async (logId) => {
    const response = await api.post(`/api/notifications/admin/emails/${logId}/retry`);
    return response.data;
};

export default api;
