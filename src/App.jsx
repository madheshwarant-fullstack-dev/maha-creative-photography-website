import React, { Suspense, lazy, useEffect } from "react";
import {
    BrowserRouter,
    Routes,
    Route,
    useLocation,
} from "react-router-dom";

import Navbar from "./components/Navbar";
import Footer from "./components/Footer";

import AdminProtectedRoute from "./components/AdminProtectedRoute";
import ClientProtectedRoute from "./components/ClientProtectedRoute";

// Keep landing & embedded home sections static; lazy-load separate & admin routes
import Home from "./pages/client/Home";
import About from "./pages/client/About";
import Services from "./pages/client/Services";
import Gallery from "./pages/client/Gallery";
import Packages from "./pages/client/Packages";
import Contact from "./pages/client/Contact";

const PackageDetail = lazy(() => import("./pages/client/PackageDetail"));
const Reviews = lazy(() => import("./pages/client/Reviews"));
const Booking = lazy(() => import("./pages/client/Booking"));
const BookingSuccess = lazy(() => import("./pages/client/BookingSuccess"));
const Login = lazy(() => import("./pages/client/Login"));
const ForgotPassword = lazy(() => import("./pages/client/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/client/ResetPassword"));
const Signup = lazy(() => import("./pages/client/Signup"));
const Profile = lazy(() => import("./pages/client/Profile"));
const MyBookings = lazy(() => import("./pages/client/MyBookings"));
const NotFound = lazy(() => import("./pages/client/NotFound"));

const AdminLogin = lazy(() => import("./pages/admin/AdminLogin"));
const AdminForgotPassword = lazy(() => import("./pages/admin/AdminForgotPassword"));
const AdminResetPassword = lazy(() => import("./pages/admin/AdminResetPassword"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const Users = lazy(() => import("./pages/admin/Users"));
const Bookings = lazy(() => import("./pages/admin/Bookings"));
const BookingCalendarManagement = lazy(() => import("./pages/admin/BookingCalendarManagement"));
const ReviewsManagement = lazy(() => import("./pages/admin/ReviewsManagement"));
const InvoiceManagement = lazy(() => import("./pages/admin/InvoiceManagement"));
const ReminderManagement = lazy(() => import("./pages/admin/ReminderManagement"));
const WhatsAppManagement = lazy(() => import("./pages/admin/WhatsAppManagement"));
const EmailMonitoring = lazy(() => import("./pages/admin/EmailMonitoring"));
const GalleryManagement = lazy(() => import("./pages/admin/GalleryManagement"));
const PackageManagement = lazy(() => import("./pages/admin/PackageManagement"));
const Messages = lazy(() => import("./pages/admin/Messages"));

function ScrollToTop() {
    const { pathname } = useLocation();

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);

    return null;
}

function RouteFallback() {
    return (
        <div className="container py-5 text-center" style={{ minHeight: "50vh" }}>
            <div className="spinner-border text-dark" role="status">
                <span className="visually-hidden">Loading page...</span>
            </div>
        </div>
    );
}

function App() {
    return (
        <BrowserRouter>
            <ScrollToTop />

            <Suspense fallback={<RouteFallback />}>
                <Routes>
                    {/* ================= CLIENT PUBLIC ================= */}

                    <Route
                        path="/"
                        element={
                            <>
                                <Navbar />
                                <Home />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/about"
                        element={
                            <>
                                <Navbar />
                                <About />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/services"
                        element={
                            <>
                                <Navbar />
                                <Services />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/gallery"
                        element={
                            <>
                                <Navbar />
                                <Gallery />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/packages"
                        element={
                            <>
                                <Navbar />
                                <Packages />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/package/:packageId"
                        element={
                            <>
                                <Navbar />
                                <PackageDetail />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/reviews"
                        element={
                            <>
                                <Navbar />
                                <Reviews />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/booking"
                        element={
                            <>
                                <Navbar />
                                <Booking />
                                <Footer />
                            </>
                        }
                    />

                    <Route
                        path="/contact"
                        element={
                            <>
                                <Navbar />
                                <Contact />
                                <Footer />
                            </>
                        }
                    />

                    <Route path="/login" element={<Login />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password/:token" element={<ResetPassword />} />
                    <Route path="/signup" element={<Signup />} />

                    {/* ================= CLIENT PROTECTED ================= */}

                    <Route element={<ClientProtectedRoute />}>
                        <Route
                            path="/profile"
                            element={
                                <>
                                    <Navbar />
                                    <Profile />
                                    <Footer />
                                </>
                            }
                        />

                        <Route
                            path="/my-bookings"
                            element={
                                <>
                                    <Navbar />
                                    <MyBookings />
                                    <Footer />
                                </>
                            }
                        />

                        <Route
                            path="/booking-success/:bookingId"
                            element={
                                <>
                                    <Navbar />
                                    <BookingSuccess />
                                    <Footer />
                                </>
                            }
                        />
                    </Route>

                    {/* ================= ADMIN AUTH ================= */}

                    <Route path="/admin/login" element={<AdminLogin />} />
                    <Route path="/admin/forgot-password" element={<AdminForgotPassword />} />
                    <Route path="/admin/reset-password/:token" element={<AdminResetPassword />} />

                    {/* ================= ADMIN PROTECTED ================= */}

                    <Route element={<AdminProtectedRoute />}>
                        <Route path="/admin/dashboard" element={<Dashboard />} />
                        <Route path="/admin/users" element={<Users />} />
                        <Route path="/admin/bookings" element={<Bookings />} />
                        <Route
                            path="/admin/booking-calendar"
                            element={<BookingCalendarManagement />}
                        />
                        <Route path="/admin/reviews" element={<ReviewsManagement />} />
                        <Route path="/admin/invoices" element={<InvoiceManagement />} />
                        <Route path="/admin/reminders" element={<ReminderManagement />} />
                        <Route path="/admin/whatsapp" element={<WhatsAppManagement />} />
                        <Route path="/admin/email-monitoring" element={<EmailMonitoring />} />
                        <Route path="/admin/gallery" element={<GalleryManagement />} />
                        <Route path="/admin/packages" element={<PackageManagement />} />
                        <Route path="/admin/messages" element={<Messages />} />
                    </Route>

                    {/* ================= 404 CATCH-ALL ================= */}
                    <Route
                        path="*"
                        element={
                            <>
                                <Navbar />
                                <NotFound />
                                <Footer />
                            </>
                        }
                    />
                </Routes>
            </Suspense>
        </BrowserRouter>
    );
}

export default App;
