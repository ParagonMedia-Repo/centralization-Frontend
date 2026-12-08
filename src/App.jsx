import React from "react";
import Navbar from "./components/Navbar.jsx";
import { Routes, Route, useLocation, Navigate } from "react-router-dom";
import Homepage from "./pages/Homepage";
import Domains from "./pages/Domains";
import CallGridLander from "./pages/CallGridLander";
import Footer from "./components/Footer.jsx";
import EditRoute from "./pages/EditRoute.jsx";
import Accounting from "./pages/Accounting.jsx";
import CallGridAccounting from "./pages/CallGridAccounting.jsx";
import StatePerformance from "./pages/StatePerformance.jsx";
import TvAdSpend from "./pages/TvAdSpend.jsx";
import RedTrack from "./pages/RedTrack.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import RoleProtectedRoute from "./components/RoleProtectedRoute.jsx";
import TestRun from "./testing/TestRun.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

function App() {
  const location = useLocation();
  const isDomainsPage = location.pathname === "/domains";

  return (
    <ErrorBoundary>
      <Navbar />
      <Routes>
        <Route path="/" element={<Homepage />} />
        <Route
          path="/domains"
          element={
            <ProtectedRoute>
              <Domains />
            </ProtectedRoute>
          }
        />
        <Route
          path="/create"
          element={
            <ProtectedRoute>
              <Navigate to="/create-callgrid" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="/create-callgrid"
          element={
            <ProtectedRoute>
              <CallGridLander />
            </ProtectedRoute>
          }
        />
        <Route
          path="/edit/:domain/:route"
          element={
            <ProtectedRoute>
              <EditRoute />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting"
          element={
            <RoleProtectedRoute allowedRoles={["tech", "ceo", "admin"]}>
              <Accounting />
            </RoleProtectedRoute>
          }
        />
        <Route
          path="/accounting/callgrid"
          element={
            <RoleProtectedRoute allowedRoles={["tech", "ceo", "admin"]}>
              <CallGridAccounting />
            </RoleProtectedRoute>
          }
        />
        <Route
          path="/state-performance"
          element={
            <RoleProtectedRoute allowedRoles={["mediabuyer", "tech", "ceo"]}>
              <StatePerformance />
            </RoleProtectedRoute>
          }
        />
        <Route
          path="/tv-adspend"
          element={
            <RoleProtectedRoute allowedRoles={["tech", "ceo", "admin"]}>
              <TvAdSpend />
            </RoleProtectedRoute>
          }
        />
        <Route
          path="/redtrack"
          element={
            <RoleProtectedRoute
              allowedRoles={["tech", "ceo", "admin", "mediabuyer"]}
            >
              <RedTrack />
            </RoleProtectedRoute>
          }
        />
        <Route path="/test" element={<TestRun />} />
      </Routes>
      {!isDomainsPage && <Footer />}
      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop={false}
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="light"
      />
    </ErrorBoundary>
  );
}

export default App;
