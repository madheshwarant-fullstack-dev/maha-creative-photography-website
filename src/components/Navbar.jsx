import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { isJwtExpired } from "../services/api";

const readAuthFromStorage = () => {
    const token = localStorage.getItem("token");
    const userData = localStorage.getItem("user");
    if (token && userData) {
        if (isJwtExpired(token)) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            return { user: null, isLoggedIn: false };
        }
        try {
            return { user: JSON.parse(userData), isLoggedIn: true };
        } catch {
            return { user: null, isLoggedIn: false };
        }
    }
    return { user: null, isLoggedIn: false };
};

function Navbar() {
    const navigate = useNavigate();
    const location = useLocation();

    const [{ user, isLoggedIn }, setAuth] = useState(readAuthFromStorage);

    useEffect(() => {
        const syncAuth = () => {
            setAuth(readAuthFromStorage());
        };
        Promise.resolve().then(syncAuth);

        window.addEventListener("storage", syncAuth);
        return () => {
            window.removeEventListener("storage", syncAuth);
        };
    }, [location.pathname]);

    // Collapse mobile nav drawer smoothly after SPA navigation
    const closeMobileMenu = () => {
        const navCollapse = document.getElementById("mainNavbar");
        if (navCollapse && navCollapse.classList.contains("show")) {
            navCollapse.classList.remove("show");
            const toggler = document.querySelector('[data-bs-target="#mainNavbar"]');
            if (toggler) toggler.setAttribute("aria-expanded", "false");
        }
    };

    useEffect(() => {
        closeMobileMenu();
    }, [location.pathname]);

    // ================= LOGOUT =================

    const handleLogout = () => {
        closeMobileMenu();
        const wasAdmin = user?.role === "admin";
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        setAuth({ user: null, isLoggedIn: false });
        window.dispatchEvent(new Event("storage"));
        navigate(wasAdmin ? "/admin/login" : "/login");
    };

    return (
        <nav className="navbar navbar-expand-lg navbar-dark bg-dark shadow-sm sticky-top">

            <div className="container">

                {/* ================= LOGO ================= */}

                <Link
                    className="navbar-brand d-flex align-items-center"
                    to="/"
                >
                    <picture>
                        <source srcSet="/images/Logo.webp" type="image/webp" />
                        <img
                            src="/images/Logo.png"
                            alt="Maha Creative Photography"
                            height="45"
                            decoding="async"
                            style={{
                                height: "45px",
                                width: "auto",
                                objectFit: "contain",
                            }}
                        />
                    </picture>
                </Link>

                {/* ================= MOBILE TOGGLE ================= */}

                <button
                    className="navbar-toggler"
                    type="button"
                    data-bs-toggle="collapse"
                    data-bs-target="#mainNavbar"
                    aria-controls="mainNavbar"
                    aria-expanded="false"
                    aria-label="Toggle navigation"
                >
                    <span className="navbar-toggler-icon"></span>
                </button>

                {/* ================= NAVIGATION ================= */}

                <div
                    className="collapse navbar-collapse"
                    id="mainNavbar"
                >
                    <ul className="navbar-nav ms-auto align-items-lg-center">

                        {/* HOME */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/"
                            >
                                Home
                            </Link>
                        </li>

                        {/* ABOUT */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/about"
                            >
                                About
                            </Link>
                        </li>

                        {/* SERVICES */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/services"
                            >
                                Services
                            </Link>
                        </li>

                        {/* GALLERY */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/gallery"
                            >
                                Gallery
                            </Link>
                        </li>

                        {/* PACKAGES */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/packages"
                            >
                                Packages
                            </Link>
                        </li>

                        {/* REVIEWS */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/reviews"
                            >
                                Reviews
                            </Link>
                        </li>

                        {/* CONTACT */}

                        <li className="nav-item">
                            <Link
                                className="nav-link"
                                to="/contact"
                            >
                                Contact
                            </Link>
                        </li>

                        {/* ================= LOGGED OUT ================= */}

                        {!isLoggedIn && (
                            <>
                                {/* LOGIN */}

                                <li className="nav-item ms-lg-2">
                                    <Link
                                        className="btn btn-outline-light btn-sm px-3"
                                        to="/login"
                                    >
                                        Login
                                    </Link>
                                </li>

                                {/* SIGNUP */}

                                <li className="nav-item ms-lg-2">
                                    <Link
                                        className="btn btn-pink btn-sm px-3"
                                        to="/signup"
                                    >
                                        Signup
                                    </Link>
                                </li>
                            </>
                        )}

                        {/* ================= LOGGED IN ================= */}

                        {isLoggedIn && user && (
                            <li className="nav-item dropdown ms-lg-2">

                                <button
                                    className="btn btn-outline-light btn-sm dropdown-toggle px-3"
                                    type="button"
                                    data-bs-toggle="dropdown"
                                    aria-expanded="false"
                                >
                                    <i className="bi bi-person-fill"></i>{" "}
                                    {user.name}
                                </button>

                                <ul className="dropdown-menu dropdown-menu-end shadow">

                                    {user.role === "admin" ? (
                                        <>
                                            <li>
                                                <Link
                                                    className="dropdown-item"
                                                    to="/admin/dashboard"
                                                >
                                                    <i className="bi bi-speedometer2"></i> Admin Dashboard
                                                </Link>
                                            </li>
                                            <li>
                                                <Link
                                                    className="dropdown-item"
                                                    to="/admin/bookings"
                                                >
                                                    <i className="bi bi-calendar-check-fill"></i> Manage Bookings
                                                </Link>
                                            </li>
                                        </>
                                    ) : (
                                        <>
                                            {/* PROFILE */}
                                            <li>
                                                <Link
                                                    className="dropdown-item"
                                                    to="/profile"
                                                >
                                                    <i className="bi bi-person-fill"></i> My Profile
                                                </Link>
                                            </li>

                                            {/* MY BOOKINGS */}
                                            <li>
                                                <Link
                                                    className="dropdown-item"
                                                    to="/my-bookings"
                                                >
                                                    <i className="bi bi-camera-fill"></i> My Bookings
                                                </Link>
                                            </li>
                                        </>
                                    )}

                                    <li>
                                        <hr className="dropdown-divider" />
                                    </li>

                                    {/* LOGOUT */}

                                    <li>
                                        <button
                                            className="dropdown-item text-danger"
                                            onClick={
                                                handleLogout
                                            }
                                        >
                                            <i className="bi bi-door-open-fill"></i> Logout
                                        </button>
                                    </li>

                                </ul>

                            </li>
                        )}

                    </ul>
                </div>

            </div>
        </nav>
    );
}

export default Navbar;