import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { isJwtExpired } from "../services/api";

function ClientProtectedRoute() {
    const token = localStorage.getItem("token");
    const userData = localStorage.getItem("user");

    let user = null;

    try {
        user = userData ? JSON.parse(userData) : null;
    } catch (error) {
        console.error("Invalid user data:", error);
    }

    // No token or expired/malformed JWT → Client Login
    if (!token || isJwtExpired(token)) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");

        return <Navigate to="/login" replace />;
    }

    // User data missing
    if (!user) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");

        return <Navigate to="/login" replace />;
    }

    // Admin should not use client protected route
    if (user.role === "admin") {
        return <Navigate to="/admin/dashboard" replace />;
    }

    // Client authenticated → allow access
    return <Outlet />;
}

export default ClientProtectedRoute;
