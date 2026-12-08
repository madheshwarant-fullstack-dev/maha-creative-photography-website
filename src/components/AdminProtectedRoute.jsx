import React, { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { API_URL, isJwtExpired } from "../services/api";

function AdminProtectedRoute() {
    const location = useLocation();
    const token = localStorage.getItem("token");
    const userData = localStorage.getItem("user");
    const [sessionInvalid, setSessionInvalid] = useState(false);

    let user = null;
    try {
        user = userData ? JSON.parse(userData) : null;
    } catch (error) {
        console.error("Invalid user data:", error);
    }

    const locallyInvalid =
        !token ||
        isJwtExpired(token) ||
        !user ||
        user.role !== "admin";

    useEffect(() => {
        if (locallyInvalid) return;

        const controller = new AbortController();
        let active = true;

        (async () => {
            try {
                const res = await fetch(`${API_URL}/api/auth/profile`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                    signal: controller.signal,
                });

                if (!active) return;

                if (res.status === 401 || res.status === 403) {
                    localStorage.removeItem("token");
                    localStorage.removeItem("user");
                    setSessionInvalid(true);
                } else if (res.ok) {
                    const data = await res.json();
                    if (data?.user?.role && data.user.role !== "admin") {
                        localStorage.removeItem("token");
                        localStorage.removeItem("user");
                        setSessionInvalid(true);
                    }
                }
            } catch {
                // Ignore transient network errors; backend endpoints enforce auth per request
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [locallyInvalid, token]);

    if (locallyInvalid || sessionInvalid) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");

        return (
            <Navigate
                to="/admin/login"
                replace
                state={{
                    from: location.pathname,
                    sessionMessage:
                        "Your admin session has expired or is invalid. Please log in again.",
                }}
            />
        );
    }

    return <Outlet />;
}

export default AdminProtectedRoute;
