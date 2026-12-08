import React from "react";
import { Link } from "react-router-dom";
import "./Dashboard.css";
import AdminBookingCalendar from "../../components/AdminBookingCalendar";

function BookingCalendarManagement() {
    return (
        <div className="container py-5 admin-dashboard">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
                <div>
                    <div className="mb-2">
                        <Link
                            to="/admin/dashboard"
                            className="btn btn-outline-dark btn-sm"
                        >
                            <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
                            Back to Dashboard
                        </Link>
                    </div>
                    <h1 className="fw-bold dashboard-title mb-1">
                        Advanced Booking Calendar &amp; Schedule
                    </h1>
                    <p className="text-muted mb-0">
                        Manage monthly, weekly, and daily studio schedules, blocked dates, capacity limits, and buffers.
                    </p>
                </div>

                <div className="d-flex gap-2 flex-wrap">
                    <Link to="/admin/bookings" className="btn btn-dark management-btn">
                        <i className="bi bi-journal-check me-2" aria-hidden="true"></i>
                        Manage Bookings
                    </Link>
                </div>
            </div>

            <AdminBookingCalendar />
        </div>
    );
}

export default BookingCalendarManagement;
