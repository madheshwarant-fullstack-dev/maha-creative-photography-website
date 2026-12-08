import React, { useEffect, useState, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
    fetchBookingAvailability,
    createBookingApi,
    createPaymentOrderApi,
    verifyPaymentApi,
    markPaymentFailedApi,
    fetchBookingPaymentsApi,
    fetchPackages as fetchPackagesApi,
    getCachedPackage,
    getCachedPackagesList,
    isJwtExpired,
} from "../../services/api";
import BookingCalendar from "../../components/BookingCalendar";
import {
    openRazorpayCheckout,
    formatInr,
    MIN_CUSTOM_PAYMENT_INR,
    validateCustomPaymentAmount,
} from "../../utils/razorpay";

const PENDING_BOOKING_STORAGE_KEY = "mcp_pending_booking_id";

const getInitialMonthKey = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
};

const shiftMonthKey = (monthKey, delta) => {
    const [y, m] = monthKey.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
};

const parseClockTimeClient = (rawTime) => {
    if (typeof rawTime !== "string") return { valid: false, message: "Enter a valid time." };
    const cleaned = rawTime.trim().replace(/\s+/g, " ");
    if (!cleaned) return { valid: false, message: "Time is required." };

    const match12 = /^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)$/i.exec(cleaned);
    if (match12) {
        let hour = Number(match12[1]);
        const minute = match12[2] !== undefined ? Number(match12[2]) : 0;
        const period = match12[3].toUpperCase();
        if (period === "AM") {
            if (hour === 12) hour = 0;
        } else if (hour !== 12) {
            hour += 12;
        }
        return { valid: true, minutes: hour * 60 + minute };
    }

    const match24 = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(cleaned);
    if (match24) {
        return { valid: true, minutes: Number(match24[1]) * 60 + Number(match24[2]) };
    }

    return {
        valid: false,
        message: "Use a valid time format like 09:00 AM, 01:00 PM, or 14:30.",
    };
};

function Booking() {
    const navigate = useNavigate();
    const location = useLocation();

    const searchParams = new URLSearchParams(location.search);
    const packageId = searchParams.get("packageId");
    const queryBookingId = searchParams.get("bookingId");
    const navSelectedPkg = location.state?.selectedPackage;

    const initialPreselectedPkg =
        (navSelectedPkg &&
            (!packageId ||
                navSelectedPkg.packageId === packageId ||
                String(navSelectedPkg._id) === String(packageId)) &&
            navSelectedPkg) ||
        (packageId ? getCachedPackage(packageId) : null);

    const initialCachedList = getCachedPackagesList();

    const [packages, setPackages] = useState(() => {
        if (initialCachedList && initialCachedList.length > 0) return initialCachedList;
        return initialPreselectedPkg ? [initialPreselectedPkg] : [];
    });
    const [selectedPackage, setSelectedPackage] = useState(initialPreselectedPkg);

    const [formData, setFormData] = useState(() => {
        let prefill = { name: "", email: "", phone: "" };
        try {
            const raw = localStorage.getItem("user");
            if (raw) {
                const u = JSON.parse(raw);
                prefill = {
                    name: u.name || "",
                    email: u.email || "",
                    phone: u.phone || "",
                };
            }
        } catch {
            // Ignore malformed localStorage payload
        }
        return {
            name: prefill.name,
            email: prefill.email,
            phone: prefill.phone,
            eventType: "",
            eventDate: "",
            eventTime: "",
            eventEndTime: "",
            location: "",
            message: "",
        };
    });

    const [startTimeError, setStartTimeError] = useState("");
    const [endTimeError, setEndTimeError] = useState("");
    const [startTouched, setStartTouched] = useState(false);
    const [endTouched, setEndTouched] = useState(false);

    // Calendar availability state
    const [calendarMonth, setCalendarMonth] = useState(getInitialMonthKey);
    const [availabilityDays, setAvailabilityDays] = useState({});
    const [todayKey, setTodayKey] = useState(() => new Date().toISOString().split("T")[0]);
    const [maxBookingsPerDay, setMaxBookingsPerDay] = useState(2);
    const [bufferMinutes, setBufferMinutes] = useState(0);
    const [calendarLoading, setCalendarLoading] = useState(true);
    const [calendarError, setCalendarError] = useState("");
    const [calendarReloadTick, setCalendarReloadTick] = useState(0);
    const [dateNotice, setDateNotice] = useState("");

    const [whatsappOptIn, setWhatsappOptIn] = useState(true);
    const [loading, setLoading] = useState(false);
    const [paymentOption, setPaymentOption] = useState("Full");
    const [customAmount, setCustomAmount] = useState("");
    const [customAmountTouched, setCustomAmountTouched] = useState(false);
    const [pendingPaymentBookingId, setPendingPaymentBookingId] = useState(
        () =>
            queryBookingId ||
            (!packageId ? sessionStorage.getItem(PENDING_BOOKING_STORAGE_KEY) : null) ||
            null
    );
    const [recoveringBooking, setRecoveringBooking] = useState(false);
    const [paymentStatusNotice, setPaymentStatusNotice] = useState("");
    const [paymentProcessing, setPaymentProcessing] = useState(false);
    const [paymentReceipt, setPaymentReceipt] = useState(null);
    const [packagesLoading, setPackagesLoading] = useState(
        () => !initialCachedList && !initialPreselectedPkg
    );
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [toast, setToast] = useState({ show: false, type: "success", text: "" });
    const toastTimerRef = useRef(null);

    const showToast = useCallback((type, text) => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ show: true, type, text });
        toastTimerRef.current = setTimeout(() => {
            setToast((prev) => ({ ...prev, show: false }));
        }, 5500);
    }, []);

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token || isJwtExpired(token)) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            navigate("/login");
            return;
        }

        try {
            const rawUser = localStorage.getItem("user");
            const parsedUser = rawUser ? JSON.parse(rawUser) : null;
            if (parsedUser?.role === "admin") {
                navigate("/admin/bookings", { replace: true });
                return;
            }
        } catch {
            // Ignore malformed localStorage payload
        }

        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;
            try {
                const data = await fetchPackagesApi(controller.signal);
                if (active && data?.success && Array.isArray(data.packages)) {
                    setPackages(data.packages);
                }
            } catch (err) {
                if (err.name !== "AbortError" && err.name !== "CanceledError") {
                    console.error("Packages fetch error:", err);
                }
            } finally {
                if (active) setPackagesLoading(false);
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [navigate]);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        (async () => {
            await Promise.resolve();
            if (!active) return;

            setCalendarLoading(true);
            setCalendarError("");

            try {
                const data = await fetchBookingAvailability(calendarMonth, controller.signal);
                if (!active) return;
                if (data?.success) {
                    setAvailabilityDays(data.days || {});
                    if (data.today) setTodayKey(data.today);
                    if (typeof data.maxBookingsPerDay === "number") {
                        setMaxBookingsPerDay(data.maxBookingsPerDay);
                    }
                    if (typeof data.bufferMinutes === "number") {
                        setBufferMinutes(data.bufferMinutes);
                    }
                } else {
                    setCalendarError(data?.message || "Unable to fetch calendar availability.");
                }
            } catch (err) {
                if (!active || err.name === "CanceledError" || err.name === "AbortError") return;
                console.error("Availability fetch error:", err);
                setCalendarError("Unable to load booking calendar availability. Please retry.");
            } finally {
                if (active) setCalendarLoading(false);
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [calendarMonth, calendarReloadTick]);

    useEffect(() => {
        if (packageId && packages.length > 0) {
            const foundPackage = packages.find(
                (item) => item.packageId === packageId || item._id === packageId
            );
            if (foundPackage) {
                Promise.resolve().then(() => setSelectedPackage(foundPackage));
            }
        }
    }, [packageId, packages]);

    const validateTimesAgainstDay = (startRaw, endRaw, dateKey) => {
        const sParsed = parseClockTimeClient(startRaw);
        const eParsed = parseClockTimeClient(endRaw);

        const sErr = !startRaw.trim()
            ? "Event starting time is required (e.g. 09:00 AM)."
            : !sParsed.valid
            ? sParsed.message
            : "";

        let eErr = !endRaw.trim()
            ? "Event ending time is required (e.g. 01:00 PM)."
            : !eParsed.valid
            ? eParsed.message
            : "";

        if (!sErr && !eErr && eParsed.minutes <= sParsed.minutes) {
            eErr = "Ending time must be later than starting time on the selected date.";
        }

        // Check client-side interval overlap preview if a date is selected
        if (!sErr && !eErr && dateKey && availabilityDays?.[dateKey]) {
            const info = availabilityDays[dateKey];
            if (info.hasLegacyIncomplete) {
                eErr =
                    "This date has a booking with an unscheduled ending time. Please pick another date or contact the studio.";
            } else if (Array.isArray(info.reservedSlots)) {
                const conflict = info.reservedSlots.find(
                    (slot) =>
                        sParsed.minutes < slot.endMinutes + bufferMinutes &&
                        eParsed.minutes > slot.startMinutes - bufferMinutes
                );
                if (conflict) {
                    const bufNote =
                        bufferMinutes > 0
                            ? ` (including ${bufferMinutes}-min buffer)`
                            : "";
                    eErr = `Overlaps with existing booking (${conflict.startTime} – ${conflict.endTime})${bufNote}. Choose a different time.`;
                }
            }
        }

        return { sErr, eErr, sParsed, eParsed };
    };

    const handleChange = (e) => {
        const { name, value } = e.target;

        if (name === "eventTime" || name === "eventEndTime") {
            const nextStart = name === "eventTime" ? value : formData.eventTime;
            const nextEnd = name === "eventEndTime" ? value : formData.eventEndTime;
            setFormData((prev) => ({ ...prev, [name]: value }));

            const { sErr, eErr } = validateTimesAgainstDay(
                nextStart,
                nextEnd,
                formData.eventDate
            );
            if (startTimeError || name === "eventTime") {
                setStartTimeError(startTouched ? sErr : "");
            }
            if (endTimeError || name === "eventEndTime") {
                setEndTimeError(endTouched ? eErr : "");
            }
            return;
        }

        if (name === "eventDate") {
            setDateNotice("");
            setError("");
            const monthOfPicked = value ? value.slice(0, 7) : "";
            if (monthOfPicked && /^\d{4}-\d{2}$/.test(monthOfPicked) && monthOfPicked !== calendarMonth) {
                setCalendarMonth(monthOfPicked);
            }

            if (value && todayKey && value < todayKey) {
                setDateNotice("Past dates cannot be selected. Please choose today or an upcoming date.");
                showToast("warning", "Past dates are disabled.");
                return;
            }

            const dayInfo = availabilityDays?.[value];
            if (dayInfo && (dayInfo.status === "blocked" || dayInfo.status === "full")) {
                const reasonMsg =
                    dayInfo.status === "blocked"
                        ? dayInfo.blockedNote
                            ? `${value} is unavailable: ${dayInfo.blockedNote}.`
                            : `${value} is manually blocked by our studio.`
                        : `${value} is fully booked (${dayInfo.activeBookings}/${dayInfo.maxBookingsPerDay}). Please pick another date.`;
                setDateNotice(reasonMsg);
                showToast("warning", reasonMsg);
                return;
            }

            setFormData((prev) => ({ ...prev, eventDate: value }));
            if (startTouched || endTouched) {
                const { sErr, eErr } = validateTimesAgainstDay(
                    formData.eventTime,
                    formData.eventEndTime,
                    value
                );
                setStartTimeError(startTouched ? sErr : "");
                setEndTimeError(endTouched ? eErr : "");
            }
            return;
        }

        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const handleCalendarDateSelect = (dateKey, dayInfo) => {
        if (pendingPaymentBookingId) return;
        setError("");
        setDateNotice("");

        if (dayInfo?.status === "past") {
            setDateNotice("Past dates cannot be booked.");
            return;
        }
        if (dayInfo?.status === "blocked") {
            setDateNotice(
                dayInfo.blockedNote
                    ? `${dateKey} is blocked by our studio: ${dayInfo.blockedNote}`
                    : `${dateKey} is blocked by our studio. Please choose another date.`
            );
            return;
        }
        if (dayInfo?.status === "full") {
            setDateNotice(
                `${dateKey} is fully booked (${dayInfo.activeBookings}/${dayInfo.maxBookingsPerDay} bookings). Please pick another open date.`
            );
            return;
        }

        setFormData((prev) => ({ ...prev, eventDate: dateKey }));
        setPendingPaymentBookingId(null);
        if (startTouched || endTouched) {
            const { sErr, eErr } = validateTimesAgainstDay(
                formData.eventTime,
                formData.eventEndTime,
                dateKey
            );
            setStartTimeError(startTouched ? sErr : "");
            setEndTimeError(endTouched ? eErr : "");
        }
    };

    const handlePackageChange = (e) => {
        if (pendingPaymentBookingId) return;
        const selectedId = e.target.value;
        const foundPackage = packages.find(
            (item) => item.packageId === selectedId || item._id === selectedId
        );
        setSelectedPackage(foundPackage || null);
        setCustomAmount("");
        setCustomAmountTouched(false);
    };

    const handleDiscardSavedBooking = () => {
        sessionStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
        setPendingPaymentBookingId(null);
        setPaymentStatusNotice("");
        setError("");
        setCustomAmount("");
        setCustomAmountTouched(false);
        setPaymentOption("Full");
        if (queryBookingId) {
            navigate(packageId ? `/booking?packageId=${encodeURIComponent(packageId)}` : "/booking", {
                replace: true,
            });
        }
    };

    // Case D: Recover pending or verified booking across page refreshes
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;

        const targetRecoveryId =
            queryBookingId ||
            (!packageId ? sessionStorage.getItem(PENDING_BOOKING_STORAGE_KEY) : null);
        if (!targetRecoveryId) return;

        let active = true;
        (async () => {
            try {
                setRecoveringBooking(true);
                const data = await fetchBookingPaymentsApi(targetRecoveryId);
                if (!active || !data?.success || !data.booking) return;

                const savedBooking = data.booking;
                const paidAmt = Math.max(0, Number(savedBooking.paidAmount || 0) || 0);

                // Already verified -> redirect automatically to confirmed screen
                if (
                    savedBooking.paymentVerified ||
                    paidAmt > 0 ||
                    savedBooking.status === "Confirmed"
                ) {
                    sessionStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
                    navigate(`/booking-success/${savedBooking._id}`, { replace: true });
                    return;
                }

                // Cancelled booking -> clear pending recovery state
                if (savedBooking.status === "Cancelled") {
                    sessionStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
                    setPendingPaymentBookingId(null);
                    return;
                }

                // Restore pending/failed booking details so user can retry without duplicates
                setPendingPaymentBookingId(savedBooking._id);
                sessionStorage.setItem(PENDING_BOOKING_STORAGE_KEY, savedBooking._id);
                setFormData({
                    name: savedBooking.name || "",
                    email: savedBooking.email || "",
                    phone: savedBooking.phone || "",
                    eventType: savedBooking.eventType || "",
                    eventDate: savedBooking.eventDateKey || "",
                    eventTime: savedBooking.eventTime || "",
                    eventEndTime: savedBooking.eventEndTime || "",
                    location: savedBooking.location || "",
                    message: savedBooking.message || "",
                });

                const restoredPrice = Math.max(
                    0,
                    Number(savedBooking.totalAmount ?? savedBooking.packagePrice ?? 0) || 0
                );
                if (savedBooking.packageName || savedBooking.packageId) {
                    setSelectedPackage({
                        packageId: savedBooking.packageId || "",
                        name: savedBooking.packageName || "Selected Package",
                        category: "Recovered Booking",
                        delivery: "Standard Studio Timeline",
                        price: restoredPrice,
                    });
                }

                if (
                    savedBooking.requestedAmount > 0 &&
                    savedBooking.requestedAmount < restoredPrice
                ) {
                    setPaymentOption("Custom");
                    setCustomAmount(String(savedBooking.requestedAmount));
                }

                if (savedBooking.paymentStatus === "Failed") {
                    setError(
                        "Previous payment attempt failed. Your booking details are preserved below — enter your payment amount and click Retry Payment."
                    );
                } else {
                    setPaymentStatusNotice(
                        "Recovered your saved booking. Payment is still pending — click Retry Payment below to complete your booking."
                    );
                }
            } catch {
                // Booking no longer accessible or invalid -> clear stale storage cleanly
                sessionStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
                setPendingPaymentBookingId(null);
            } finally {
                if (active) setRecoveringBooking(false);
            }
        })();

        return () => {
            active = false;
        };
    }, [queryBookingId, packageId, navigate]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading || paymentProcessing) return;

        setError("");
        setSuccess("");
        setPaymentReceipt(null);

        const token = localStorage.getItem("token");
        if (!token || isJwtExpired(token)) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            navigate("/login");
            return;
        }

        if (!formData.name.trim()) {
            setError("Please enter your full name.");
            return;
        }

        const cleanEmail = formData.email.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            setError("Please enter a valid email address.");
            return;
        }

        const phoneDigits = formData.phone.replace(/\D/g, "");
        if (phoneDigits.length < 7 || phoneDigits.length > 15) {
            setError("Please enter a valid phone number (7 to 15 digits).");
            return;
        }

        if (!formData.eventType) {
            setError("Please select an event type.");
            return;
        }

        if (!formData.eventDate) {
            setError("Please select an available event date from the calendar.");
            return;
        }

        if (todayKey && formData.eventDate < todayKey) {
            setError("Past dates cannot be booked. Please pick an upcoming date.");
            return;
        }

        setStartTouched(true);
        setEndTouched(true);
        const { sErr, eErr } = validateTimesAgainstDay(
            formData.eventTime,
            formData.eventEndTime,
            formData.eventDate
        );
        setStartTimeError(sErr);
        setEndTimeError(eErr);

        if (sErr || eErr) {
            const msg = sErr || eErr;
            setError(msg);
            showToast("warning", msg);
            return;
        }

        if (!formData.location.trim()) {
            setError("Please enter the event location.");
            return;
        }

        const packageTotalCheck = Math.max(0, Number(selectedPackage?.price) || 0);
        if (packageTotalCheck > 0 && paymentOption === "Custom") {
            setCustomAmountTouched(true);
            const customValidation = validateCustomPaymentAmount(customAmount, packageTotalCheck);
            if (!customValidation.valid) {
                setError(customValidation.error);
                showToast("warning", customValidation.error);
                return;
            }
        }

        try {
            setLoading(true);
            setPaymentStatusNotice("");

            const bookingData = {
                name: formData.name,
                email: formData.email,
                phone: formData.phone,
                eventType: formData.eventType,
                eventDate: formData.eventDate,
                eventTime: formData.eventTime.trim().replace(/\s+/g, " "),
                eventEndTime: formData.eventEndTime.trim().replace(/\s+/g, " "),
                location: formData.location,
                message: formData.message,
                packageId: selectedPackage?.packageId || selectedPackage?._id || "",
                packageName: selectedPackage?.name || "",
                packagePrice: selectedPackage?.price || 0,
                whatsappOptIn,
            };

            const packagePriceNum = Math.max(0, Number(selectedPackage?.price) || 0);

            // Free / custom enquiry without priced package -> standard booking submission
            if (packagePriceNum <= 0) {
                const data = await createBookingApi(bookingData);

                if (data?.success) {
                    const msg =
                        data.message ||
                        "Booking submitted successfully! A confirmation email has been sent.";
                    setSuccess(msg);
                    showToast("success", msg);

                    setFormData((prev) => ({
                        ...prev,
                        eventType: "",
                        eventDate: "",
                        eventTime: "",
                        eventEndTime: "",
                        location: "",
                        message: "",
                    }));
                    setSelectedPackage(null);
                    setStartTimeError("");
                    setEndTimeError("");
                    setStartTouched(false);
                    setEndTouched(false);
                    setDateNotice("");

                    setCalendarReloadTick((t) => t + 1);
                } else {
                    const errMsg = data?.message || "Unable to create booking";
                    setError(errMsg);
                    showToast("danger", errMsg);
                }
                return;
            }

            // 1. Create Pending booking once (reuse if user retries cancelled/failed checkout)
            let targetBookingId = pendingPaymentBookingId;
            if (!targetBookingId) {
                const bookingResp = await createBookingApi(bookingData);
                if (!bookingResp?.success || !bookingResp.booking?._id) {
                    const errMsg = bookingResp?.message || "Unable to create booking";
                    setError(errMsg);
                    showToast("danger", errMsg);
                    return;
                }
                targetBookingId = bookingResp.booking._id;
                setPendingPaymentBookingId(targetBookingId);
                sessionStorage.setItem(PENDING_BOOKING_STORAGE_KEY, targetBookingId);
                navigate(`/booking?bookingId=${encodeURIComponent(targetBookingId)}`, {
                    replace: true,
                });
                setCalendarReloadTick((t) => t + 1);
            }

            // 2. Create authoritative Razorpay Order on backend
            const orderData = await createPaymentOrderApi({
                bookingId: targetBookingId,
                paymentType: paymentOption === "Custom" ? "Custom" : "Full",
                customAmount: paymentOption === "Custom" ? Number(customAmount) : null,
            });

            if (!orderData?.success || !orderData.order?.id) {
                const errMsg = orderData?.message || "Unable to initialize Razorpay checkout.";
                setError(errMsg);
                showToast("danger", errMsg);
                return;
            }

            setLoading(false);
            setPaymentProcessing(true);

            // 3. Open Razorpay Standard Checkout modal
            await openRazorpayCheckout({
                orderData,
                description: `${selectedPackage?.name || formData.eventType} (${orderData.paymentType} Payment)`,
                onSuccess: async (rzpResponse) => {
                    try {
                        setPaymentProcessing(true);
                        const verifyRes = await verifyPaymentApi({
                            bookingId: targetBookingId,
                            razorpay_order_id: rzpResponse.razorpay_order_id,
                            razorpay_payment_id: rzpResponse.razorpay_payment_id,
                            razorpay_signature: rzpResponse.razorpay_signature,
                        });

                        if (verifyRes?.success) {
                            const receiptMsg =
                                verifyRes.message ||
                                "Payment verified and booking confirmed!";
                            sessionStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
                            setPendingPaymentBookingId(null);
                            showToast("success", receiptMsg);
                            setCalendarReloadTick((t) => t + 1);
                            navigate(`/booking-success/${targetBookingId}`, { replace: true });
                        } else {
                            const vErr = verifyRes?.message || "Payment verification failed.";
                            setError(vErr);
                            showToast("danger", vErr);
                        }
                    } catch (verifyErr) {
                        const vMsg =
                            verifyErr.response?.data?.message ||
                            verifyErr.message ||
                            "Payment verification failed.";
                        setError(vMsg);
                        showToast("danger", vMsg);
                    } finally {
                        setPaymentProcessing(false);
                    }
                },
                onFailure: async (failEvent) => {
                    const reason =
                        failEvent?.error?.description ||
                        failEvent?.error?.reason ||
                        "Payment declined or failed at Razorpay.";
                    await markPaymentFailedApi({
                        bookingId: targetBookingId,
                        razorpay_order_id: orderData.order.id,
                        reason,
                        cancelled: false,
                    }).catch(() => {});

                    const failMsg = `Payment failed (${reason}). Your booking details are preserved so you can retry payment or pay from My Bookings.`;
                    setError(failMsg);
                    setPaymentStatusNotice("");
                    showToast("danger", "Payment failed. Click Retry Payment to try again.");
                    setPaymentProcessing(false);
                },
                onDismiss: async () => {
                    await markPaymentFailedApi({
                        bookingId: targetBookingId,
                        razorpay_order_id: orderData.order.id,
                        reason: "Payment cancelled by customer at checkout.",
                        cancelled: true,
                    }).catch(() => {});

                    const cancelMsg =
                        "Payment was cancelled. Your booking is saved and payment is still pending.";
                    setError("");
                    setPaymentStatusNotice(cancelMsg);
                    showToast("warning", cancelMsg);
                    setPaymentProcessing(false);
                },
            });
        } catch (err) {
            if (err.response?.status === 401) {
                localStorage.removeItem("token");
                localStorage.removeItem("user");
                navigate("/login");
                return;
            }
            const errMsg =
                err.response?.data?.message || err.message || "Something went wrong";
            console.error("Booking submit error:", err);
            setError(errMsg);
            showToast("danger", errMsg);
            setCalendarReloadTick((t) => t + 1);
            setPaymentProcessing(false);
        } finally {
            setLoading(false);
        }
    };

    const selectedDayInfo = formData.eventDate ? availabilityDays?.[formData.eventDate] : null;
    const packageTotal = Math.max(0, Number(selectedPackage?.price) || 0);
    const minPaymentAllowed =
        packageTotal > 0 ? Math.min(MIN_CUSTOM_PAYMENT_INR, packageTotal) : 0;
    const customAmountValidation =
        packageTotal > 0 && paymentOption === "Custom"
            ? validateCustomPaymentAmount(customAmount, packageTotal)
            : { valid: true, amount: packageTotal, error: "" };
    const payableNowAmount =
        paymentOption === "Custom"
            ? customAmountValidation.valid
                ? customAmountValidation.amount
                : 0
            : packageTotal;
    const remainingAfterPayment = Math.max(0, packageTotal - payableNowAmount);

    return (
        <section className="py-5">
            {toast.show && (
                <div
                    className="position-fixed bottom-0 end-0 p-3"
                    style={{ zIndex: 1080 }}
                    role="status"
                    aria-live="polite"
                >
                    <div
                        className={`toast show align-items-center text-white border-0 shadow bg-${
                            toast.type === "danger"
                                ? "danger"
                                : toast.type === "warning"
                                ? "warning text-dark"
                                : "success"
                        }`}
                    >
                        <div className="d-flex">
                            <div className="toast-body fw-semibold">{toast.text}</div>
                            <button
                                type="button"
                                className={`btn-close ${
                                    toast.type === "warning" ? "" : "btn-close-white"
                                } me-2 m-auto`}
                                aria-label="Close notification"
                                onClick={() => setToast((prev) => ({ ...prev, show: false }))}
                            ></button>
                        </div>
                    </div>
                </div>
            )}

            <div className="container">
                <button
                    type="button"
                    className="btn btn-outline-dark mb-4"
                    onClick={() => navigate(-1)}
                >
                    <i className="bi bi-arrow-left me-2"></i>
                    Back
                </button>

                <div className="text-center mb-5">
                    <h2 className="fw-bold">Book Your Photography Session</h2>
                    <p className="text-muted">
                        Select an open date and enter your preferred event starting and ending times.
                    </p>
                </div>

                {success && (
                    <div className="alert alert-success text-center" role="status">
                        <div>{success}</div>
                        {paymentReceipt?.booking && (
                            <div className="mt-2 small text-dark bg-white rounded border p-2 d-inline-block text-start">
                                <div>
                                    <strong>Payment Status:</strong> {paymentReceipt.booking.paymentStatus}
                                </div>
                                <div>
                                    <strong>Paid Amount:</strong> {formatInr(paymentReceipt.booking.paidAmount)}
                                    {paymentReceipt.booking.remainingAmount > 0 && (
                                        <>
                                            {" "}
                                            | <strong>Remaining:</strong>{" "}
                                            {formatInr(paymentReceipt.booking.remainingAmount)}
                                        </>
                                    )}
                                </div>
                                {paymentReceipt.payment?.razorpayPaymentId && (
                                    <div>
                                        <strong>Razorpay ID:</strong>{" "}
                                        <code>{paymentReceipt.payment.razorpayPaymentId}</code>
                                    </div>
                                )}
                            </div>
                        )}
                        <div className="mt-3">
                            <button
                                type="button"
                                className="btn btn-dark"
                                onClick={() => navigate("/my-bookings")}
                            >
                                View My Bookings
                            </button>
                        </div>
                    </div>
                )}

                {error && (
                    <div className="alert alert-danger text-center" role="alert">
                        {error}
                    </div>
                )}

                {paymentStatusNotice && (
                    <div
                        className="alert alert-warning d-flex flex-column flex-md-row justify-content-between align-items-center gap-2"
                        role="status"
                    >
                        <span>
                            <i className="bi bi-info-circle-fill me-2" aria-hidden="true"></i>
                            {paymentStatusNotice}
                        </span>
                        {pendingPaymentBookingId && (
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-dark flex-shrink-0"
                                onClick={handleDiscardSavedBooking}
                            >
                                Start New Booking
                            </button>
                        )}
                    </div>
                )}

                {recoveringBooking && (
                    <div className="alert alert-light border text-center small mb-3">
                        Checking your saved booking status...
                    </div>
                )}

                <div className="row g-4 align-items-start">
                    {/* Interactive Availability Calendar */}
                    <div className="col-lg-5">
                        <div className="mb-3">
                            <h5 className="fw-bold mb-1">
                                <i className="bi bi-calendar3 me-2 text-danger" aria-hidden="true"></i>
                                Studio Availability Calendar
                            </h5>
                            <p className="text-muted small mb-0">
                                Max {maxBookingsPerDay} active{" "}
                                {maxBookingsPerDay === 1 ? "booking" : "bookings"} per day
                                {bufferMinutes > 0
                                    ? ` with ${bufferMinutes}-minute buffer between events`
                                    : ""}
                                . Pick any green or yellow date.
                            </p>
                        </div>

                        <BookingCalendar
                            monthKey={calendarMonth}
                            daysMap={availabilityDays}
                            todayKey={todayKey}
                            selectedDate={formData.eventDate}
                            maxBookingsPerDay={maxBookingsPerDay}
                            loading={calendarLoading}
                            error={calendarError}
                            mode="client"
                            onPrevMonth={() => setCalendarMonth((m) => shiftMonthKey(m, -1))}
                            onNextMonth={() => setCalendarMonth((m) => shiftMonthKey(m, 1))}
                            onJumpToday={() => setCalendarMonth(getInitialMonthKey())}
                            onSelectDate={handleCalendarDateSelect}
                            onRetry={() => setCalendarReloadTick((t) => t + 1)}
                        />

                        {dateNotice && (
                            <div className="alert alert-warning mt-3 py-2 px-3 small mb-0" role="alert">
                                <i className="bi bi-exclamation-triangle-fill me-2" aria-hidden="true"></i>
                                {dateNotice}
                            </div>
                        )}

                        {formData.eventDate && selectedDayInfo && (
                            <div
                                className={`alert ${
                                    selectedDayInfo.hasLegacyIncomplete ||
                                    selectedDayInfo.status === "limited"
                                        ? "alert-warning"
                                        : "alert-success"
                                } mt-3 py-2 px-3 small mb-0`}
                            >
                                <div>
                                    <i className="bi bi-check-circle-fill me-2" aria-hidden="true"></i>
                                    Selected: <strong>{formData.eventDate}</strong> —{" "}
                                    {selectedDayInfo.status === "limited"
                                        ? `Limited Availability (${selectedDayInfo.remaining} of ${selectedDayInfo.maxBookingsPerDay} slot remaining)`
                                        : `Available (${selectedDayInfo.remaining} of ${selectedDayInfo.maxBookingsPerDay} slots open)`}
                                </div>

                                {selectedDayInfo.hasLegacyIncomplete && (
                                    <div className="mt-1 text-dark">
                                        Note: A booking on this date has an incomplete time record. Please choose another date.
                                    </div>
                                )}

                                {Array.isArray(selectedDayInfo.reservedSlots) &&
                                    selectedDayInfo.reservedSlots.length > 0 && (
                                        <div className="mt-2 pt-2 border-top border-dark-subtle">
                                            <span className="fw-semibold d-block mb-1">
                                                Already reserved on this date (avoid overlapping
                                                {bufferMinutes > 0 ? ` + ${bufferMinutes}m buffer` : ""}):
                                            </span>
                                            <div className="d-flex flex-wrap gap-1">
                                                {selectedDayInfo.reservedSlots.map((slot, i) => (
                                                    <span
                                                        key={`${slot.startTime}-${i}`}
                                                        className="badge bg-dark text-white"
                                                    >
                                                        {slot.startTime} – {slot.endTime}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                            </div>
                        )}
                    </div>

                    {/* Booking Form */}
                    <div className="col-lg-7">
                        <div className="card border-0 shadow-sm">
                            <div className="card-body p-4 p-md-5">
                                <form onSubmit={handleSubmit}>
                                    {/* Name */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingName">
                                            Full Name
                                        </label>
                                        <input
                                            id="bookingName"
                                            type="text"
                                            name="name"
                                            className="form-control"
                                            value={formData.name}
                                            onChange={handleChange}
                                            autoComplete="name"
                                            required
                                        />
                                    </div>

                                    {/* Email */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingEmail">
                                            Email
                                        </label>
                                        <input
                                            id="bookingEmail"
                                            type="email"
                                            name="email"
                                            className="form-control"
                                            value={formData.email}
                                            onChange={handleChange}
                                            autoComplete="email"
                                            required
                                        />
                                    </div>

                                    {/* Phone */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingPhone">
                                            Phone
                                        </label>
                                        <input
                                            id="bookingPhone"
                                            type="tel"
                                            name="phone"
                                            className="form-control"
                                            value={formData.phone}
                                            onChange={handleChange}
                                            autoComplete="tel"
                                            required
                                        />
                                    </div>

                                    {/* Package */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingPackage">
                                            Select Package
                                        </label>

                                        {packagesLoading ? (
                                            <div className="form-control">Loading packages...</div>
                                        ) : (
                                            <select
                                                id="bookingPackage"
                                                className="form-select"
                                                value={
                                                    selectedPackage
                                                        ? selectedPackage.packageId || selectedPackage._id
                                                        : ""
                                                }
                                                disabled={Boolean(pendingPaymentBookingId)}
                                                onChange={handlePackageChange}
                                            >
                                                <option value="">Select a package</option>
                                                {packages.map((item) => (
                                                    <option
                                                        key={item._id}
                                                        value={item.packageId || item._id}
                                                    >
                                                        {item.name} - ₹
                                                        {Number(item.price).toLocaleString("en-IN")}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                    </div>

                                    {/* Selected Package */}
                                    {selectedPackage && (
                                        <div className="alert alert-light border mb-4">
                                            <h5 className="mb-2">{selectedPackage.name}</h5>
                                            <p className="mb-1">
                                                <strong>Category:</strong> {selectedPackage.category}
                                            </p>
                                            <p className="mb-1">
                                                <strong>Delivery:</strong> {selectedPackage.delivery}
                                            </p>
                                            <p className="mb-0">
                                                <strong>Total Price:</strong> {formatInr(packageTotal)}
                                            </p>
                                        </div>
                                    )}

                                    {/* Razorpay Payment Option & Custom Amount */}
                                    {packageTotal > 0 && (
                                        <fieldset className="mb-4">
                                            <legend className="form-label fw-semibold fs-6 mb-2">
                                                Choose Payment Option{" "}
                                                <span className="badge bg-light text-dark border ms-1">
                                                    Razorpay Test Mode
                                                </span>
                                            </legend>
                                            <div className="row g-2 mb-3">
                                                <div className="col-sm-6">
                                                    <label className="payment-choice-card" htmlFor="payOptionFull">
                                                        <input
                                                            id="payOptionFull"
                                                            type="radio"
                                                            name="paymentOption"
                                                            value="Full"
                                                            checked={paymentOption === "Full"}
                                                            disabled={loading || paymentProcessing}
                                                            onChange={() => {
                                                                setPaymentOption("Full");
                                                                setError("");
                                                            }}
                                                        />
                                                        <div>
                                                            <div className="fw-bold small">
                                                                Full Payment
                                                            </div>
                                                            <div className="fw-semibold text-dark">
                                                                {formatInr(packageTotal)} now
                                                            </div>
                                                            <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                                                                Pays 100% of remaining balance
                                                            </div>
                                                        </div>
                                                    </label>
                                                </div>
                                                <div className="col-sm-6">
                                                    <label className="payment-choice-card" htmlFor="payOptionCustom">
                                                        <input
                                                            id="payOptionCustom"
                                                            type="radio"
                                                            name="paymentOption"
                                                            value="Custom"
                                                            checked={paymentOption === "Custom"}
                                                            disabled={loading || paymentProcessing}
                                                            onChange={() => {
                                                                setPaymentOption("Custom");
                                                                setError("");
                                                            }}
                                                        />
                                                        <div>
                                                            <div className="fw-bold small">
                                                                Custom Amount
                                                            </div>
                                                            <div className="fw-semibold text-dark">
                                                                Pay partial amount
                                                            </div>
                                                            <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                                                                Min {formatInr(minPaymentAllowed)} – Max{" "}
                                                                {formatInr(packageTotal)}
                                                            </div>
                                                        </div>
                                                    </label>
                                                </div>
                                            </div>

                                            {paymentOption === "Custom" && (
                                                <div className="mb-3">
                                                    <label
                                                        className="form-label fw-semibold"
                                                        htmlFor="bookingCustomAmount"
                                                    >
                                                        Enter Payment Amount{" "}
                                                        <span className="text-danger">*</span>
                                                    </label>
                                                    <div className="input-group">
                                                        <span className="input-group-text">₹</span>
                                                        <input
                                                            id="bookingCustomAmount"
                                                            type="number"
                                                            inputMode="numeric"
                                                            className={`form-control ${
                                                                customAmountTouched &&
                                                                !customAmountValidation.valid
                                                                    ? "is-invalid"
                                                                    : ""
                                                            }`}
                                                            min={minPaymentAllowed}
                                                            max={packageTotal}
                                                            step="1"
                                                            placeholder={`e.g. ${Math.min(5000, packageTotal)}`}
                                                            value={customAmount}
                                                            disabled={loading || paymentProcessing}
                                                            onChange={(e) => {
                                                                setCustomAmount(e.target.value);
                                                                setCustomAmountTouched(true);
                                                            }}
                                                            onBlur={() => setCustomAmountTouched(true)}
                                                            aria-describedby="customAmountHelp"
                                                            required
                                                        />
                                                    </div>
                                                    <div id="customAmountHelp" className="form-text small">
                                                        Enter any amount between{" "}
                                                        {formatInr(minPaymentAllowed)} and{" "}
                                                        {formatInr(packageTotal)}.
                                                    </div>
                                                    {customAmountTouched && !customAmountValidation.valid && (
                                                        <div className="text-danger small mt-1" role="alert">
                                                            {customAmountValidation.error}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            <div className="bg-light border rounded p-3 small">
                                                <div className="d-flex justify-content-between mb-1">
                                                    <span className="text-muted">Total Package Price</span>
                                                    <strong>{formatInr(packageTotal)}</strong>
                                                </div>
                                                <div className="d-flex justify-content-between mb-1">
                                                    <span className="text-muted">Amount to Pay</span>
                                                    <strong className="text-dark">
                                                        {payableNowAmount > 0
                                                            ? formatInr(payableNowAmount)
                                                            : "—"}
                                                    </strong>
                                                </div>
                                                <div className="d-flex justify-content-between">
                                                    <span className="text-muted">Remaining Balance</span>
                                                    <strong
                                                        className={
                                                            remainingAfterPayment > 0
                                                                ? "text-danger"
                                                                : "text-success"
                                                        }
                                                    >
                                                        {formatInr(remainingAfterPayment)}
                                                    </strong>
                                                </div>
                                            </div>
                                        </fieldset>
                                    )}

                                    {/* Event Type */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingEventType">
                                            Event Type
                                        </label>
                                        <select
                                            id="bookingEventType"
                                            name="eventType"
                                            className="form-select"
                                            value={formData.eventType}
                                            onChange={handleChange}
                                            required
                                        >
                                            <option value="">Select event type</option>
                                            <option value="Wedding">Wedding</option>
                                            <option value="Birthday">Birthday</option>
                                            <option value="Baby Shower">Baby Shower</option>
                                            <option value="Engagement">Engagement</option>
                                            <option value="Pre Wedding">Pre Wedding</option>
                                            <option value="Baby Shoot">Baby Shoot</option>
                                            <option value="Puberty ceremony">Puberty ceremony</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>

                                    {/* Event Date */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingEventDate">
                                            Event Date <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            id="bookingEventDate"
                                            type="date"
                                            name="eventDate"
                                            className="form-control"
                                            value={formData.eventDate}
                                            onChange={handleChange}
                                            min={todayKey}
                                            required
                                        />
                                    </div>

                                    {/* Starting & Ending Time Free-Text Inputs */}
                                    <div className="row g-3 mb-3">
                                        <div className="col-md-6">
                                            <label className="form-label" htmlFor="bookingEventTime">
                                                Preferred Event Starting Time{" "}
                                                <span className="text-danger">*</span>
                                            </label>
                                            <input
                                                id="bookingEventTime"
                                                type="text"
                                                name="eventTime"
                                                className={`form-control ${
                                                    startTouched && startTimeError
                                                        ? "booking-input-invalid"
                                                        : ""
                                                }`}
                                                placeholder="Starting Time: 09:00 AM"
                                                value={formData.eventTime}
                                                onChange={handleChange}
                                                onBlur={() => {
                                                    setStartTouched(true);
                                                    const { sErr, eErr } = validateTimesAgainstDay(
                                                        formData.eventTime,
                                                        formData.eventEndTime,
                                                        formData.eventDate
                                                    );
                                                    setStartTimeError(sErr);
                                                    if (endTouched) setEndTimeError(eErr);
                                                }}
                                                maxLength={60}
                                                aria-invalid={
                                                    startTouched && startTimeError ? "true" : "false"
                                                }
                                                aria-describedby={
                                                    startTouched && startTimeError
                                                        ? "eventTime-error"
                                                        : "eventTime-help"
                                                }
                                                required
                                            />
                                            <div id="eventTime-help" className="form-text small">
                                                e.g. 09:00 AM or 14:00 (on selected date)
                                            </div>
                                            {startTouched && startTimeError && (
                                                <div
                                                    id="eventTime-error"
                                                    className="text-danger small mt-1"
                                                    role="alert"
                                                >
                                                    {startTimeError}
                                                </div>
                                            )}
                                        </div>

                                        <div className="col-md-6">
                                            <label className="form-label" htmlFor="bookingEventEndTime">
                                                Event Ending Time <span className="text-danger">*</span>
                                            </label>
                                            <input
                                                id="bookingEventEndTime"
                                                type="text"
                                                name="eventEndTime"
                                                className={`form-control ${
                                                    endTouched && endTimeError
                                                        ? "booking-input-invalid"
                                                        : ""
                                                }`}
                                                placeholder="Ending Time: 01:00 PM"
                                                value={formData.eventEndTime}
                                                onChange={handleChange}
                                                onBlur={() => {
                                                    setEndTouched(true);
                                                    const { eErr } = validateTimesAgainstDay(
                                                        formData.eventTime,
                                                        formData.eventEndTime,
                                                        formData.eventDate
                                                    );
                                                    setEndTimeError(eErr);
                                                }}
                                                maxLength={60}
                                                aria-invalid={
                                                    endTouched && endTimeError ? "true" : "false"
                                                }
                                                aria-describedby={
                                                    endTouched && endTimeError
                                                        ? "eventEndTime-error"
                                                        : "eventEndTime-help"
                                                }
                                                required
                                            />
                                            <div id="eventEndTime-help" className="form-text small">
                                                Must be later than starting time.
                                            </div>
                                            {endTouched && endTimeError && (
                                                <div
                                                    id="eventEndTime-error"
                                                    className="text-danger small mt-1"
                                                    role="alert"
                                                >
                                                    {endTimeError}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Location */}
                                    <div className="mb-3">
                                        <label className="form-label" htmlFor="bookingLocation">
                                            Event Location
                                        </label>
                                        <input
                                            id="bookingLocation"
                                            type="text"
                                            name="location"
                                            className="form-control"
                                            placeholder="Enter event location"
                                            value={formData.location}
                                            onChange={handleChange}
                                            required
                                        />
                                    </div>

                                    {/* Message */}
                                    <div className="mb-4">
                                        <label className="form-label" htmlFor="bookingMessage">
                                            Additional Message
                                        </label>
                                        <textarea
                                            id="bookingMessage"
                                            name="message"
                                            className="form-control"
                                            rows="4"
                                            placeholder="Tell us anything else about your event..."
                                            value={formData.message}
                                            onChange={handleChange}
                                        ></textarea>
                                    </div>

                                    {/* WhatsApp Notification Opt-In */}
                                    <div className="form-check mb-4">
                                        <input
                                            id="bookingWhatsappOptIn"
                                            type="checkbox"
                                            className="form-check-input"
                                            checked={whatsappOptIn}
                                            disabled={loading || paymentProcessing}
                                            onChange={(e) => setWhatsappOptIn(e.target.checked)}
                                        />
                                        <label
                                            htmlFor="bookingWhatsappOptIn"
                                            className="form-check-label small"
                                        >
                                            Send automated WhatsApp booking updates &amp; reminders to my phone number.
                                        </label>
                                    </div>

                                    <div className="d-flex flex-column gap-2">
                                        <button
                                            type="submit"
                                            className="btn btn-dark w-100 py-2"
                                            disabled={loading || paymentProcessing}
                                        >
                                            {paymentProcessing
                                                ? "Verifying Razorpay Payment..."
                                                : loading
                                                ? "Preparing Payment Order..."
                                                : packageTotal > 0
                                                ? pendingPaymentBookingId
                                                    ? payableNowAmount > 0
                                                        ? `Retry Payment (${formatInr(payableNowAmount)})`
                                                        : "Retry Payment"
                                                    : payableNowAmount > 0
                                                    ? `Proceed to Pay (${formatInr(payableNowAmount)})`
                                                    : "Proceed to Pay"
                                                : "Submit Booking"}
                                        </button>

                                        {pendingPaymentBookingId && (
                                            <button
                                                type="button"
                                                className="btn btn-outline-secondary w-100 py-2"
                                                disabled={loading || paymentProcessing}
                                                onClick={handleDiscardSavedBooking}
                                            >
                                                Discard &amp; Start New Booking
                                            </button>
                                        )}
                                    </div>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

export default Booking;
