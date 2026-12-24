import { useRouteError, Link } from "react-router-dom";


type RouteError = {
    status?: number;
    statusText?: string;
    message?: string;
};

export default function AppErrorPage() {
    const error = useRouteError() as RouteError | unknown;

    const status = (error as RouteError)?.status;
    const statusText = (error as RouteError)?.statusText;
    const message = (error as any)?.message;

    const title = status ? `Error ${status}` : "Something went wrong";
    const path = typeof window !== "undefined" ? window.location.pathname : "";
    const detail =
        statusText ||
        message ||
        (path ? `Could not load ${path}. If the app was just updated, tap Clear Cache & Reload.` : "Please try again.");

    const handleClearCacheReload = async () => {
        try {
            if ("serviceWorker" in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                await Promise.all(regs.map((r) => r.unregister()));
            }
            if ("caches" in window) {
                const keys = await caches.keys();
                await Promise.all(keys.map((k) => caches.delete(k)));
            }
            sessionStorage.removeItem("chunk_retry_refreshed");
        } catch {
            // ignore
        }
        window.location.reload();
    };

    return (
        <div
            style={{
                minHeight: "100vh",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
            }}
        >
            <div
                style={{
                    maxWidth: 520,
                    width: "100%",
                    border: "1px solid rgba(0,0,0,.1)",
                    borderRadius: 12,
                    padding: 20,
                    background: "white",
                }}
            >
                <h1 style={{ margin: 0, fontSize: 20 }}>{title}</h1>
                <p style={{ marginTop: 10, color: "rgba(0,0,0,.7)" }}>{detail}</p>

                <div style={{ marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <Link
                        to="/"
                        style={{
                            display: "inline-flex",
                            padding: "10px 12px",
                            borderRadius: 10,
                            background: "#111827",
                            color: "white",
                            textDecoration: "none",
                            fontWeight: 600,
                        }}
                    >
                        Go to Login
                    </Link>

                    <button
                        onClick={handleClearCacheReload}
                        style={{
                            display: "inline-flex",
                            padding: "10px 12px",
                            borderRadius: 10,
                            background: "rgba(17,24,39,.08)",
                            color: "#111827",
                            border: "1px solid rgba(17,24,39,.15)",
                            cursor: "pointer",
                            fontWeight: 600,
                        }}
                    >
                        Clear Cache &amp; Reload
                    </button>
                </div>
            </div>
        </div>
    );
}

