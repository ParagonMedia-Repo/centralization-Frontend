// API Configuration
function resolveApiBaseUrl() {
  if (import.meta.env.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL;
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    // Local Vite talks to the production API (nginx /api on the server).
    if (host === "localhost" || host === "127.0.0.1") {
      return "https://admin.paragonmedia.io/api/v1";
    }
    // Production: same-origin nginx proxies /api → backend :3000
    // (admin.paragonmedia.io, admin.pgnmapprovedlander.com, raw IP, etc.)
    return `${window.location.origin}/api/v1`;
  }
  return "http://138.68.231.226:3000/api/v1";
}

export const API_CONFIG = {
  BASE_URL: resolveApiBaseUrl(),
  RINGBA_ACCOUNT_ID:
    import.meta.env.VITE_RINGBA_ACCOUNT_ID ||
    "RA417e311c6e8b47538624556e6e84298a",
  RINGBA_API_TOKEN:
    import.meta.env.VITE_RINGBA_API_TOKEN ||
    "09f0c9f046f7704cb233f54b8e21375fa6c9511ba0b5dfde1608645e5da598ddab5ece0a55085ce6a17445ebd4e0cbfca5d6fb5bd7e50a56e7a1620395cdd4134c0c6b1b01e2f1485ae6e651317472f4753d0b578090d033b5d56b5d3ed0a016df03e7c7c198089e727db34100588f336c3c14b0",
  TEMPLATE_PREVIEW_BASE_URL:
    import.meta.env.VITE_TEMPLATE_PREVIEW_BASE_URL ||
    "https://approvedlanders.com",
};

// API Endpoints
export const API_ENDPOINTS = {
  AUTH: {
    LOGIN: `${API_CONFIG.BASE_URL}/auth/login`,
  },
  DOMAINS: {
    LIST: API_CONFIG.BASE_URL,
    CREATE: `${API_CONFIG.BASE_URL}/domain`,
    UPDATE: `${API_CONFIG.BASE_URL}/updateDomain`,
    DELETE: (domain) =>
      `${API_CONFIG.BASE_URL}/domain/${encodeURIComponent(domain)}`,
    RESTORE: (domain) =>
      `${API_CONFIG.BASE_URL}/domain/${encodeURIComponent(domain)}/restore`,
    /** Regenerate nginx + purge Cloudflare for one domain. */
    REGENERATE_AND_PURGE: (domain) =>
      `${API_CONFIG.BASE_URL}/domain/${encodeURIComponent(domain)}/regenerate-and-purge`,
    /** Regenerate nginx + purge Cloudflare for all active domains. */
    REGENERATE_AND_PURGE_ALL: `${API_CONFIG.BASE_URL}/domains/regenerate-and-purge-all`,
  },
  TRASH: {
    LIST: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page != null) query.set("page", String(params.page));
      if (params.limit != null) query.set("limit", String(params.limit));
      if (params.search) query.set("search", params.search);
      if (params.sortBy) query.set("sortBy", params.sortBy);
      if (params.sortOrder) query.set("sortOrder", params.sortOrder);
      const qs = query.toString();
      return `${API_CONFIG.BASE_URL}/trash${qs ? `?${qs}` : ""}`;
    },
  },
  ROUTES: {
    GET_DATA: `${API_CONFIG.BASE_URL}/data`,
    UPDATE_DATA: `${API_CONFIG.BASE_URL}/updateData`,
    DELETE: (domain, route) =>
      `${API_CONFIG.BASE_URL}/domain/${domain}/route/${route}`,
    CREATE: `${API_CONFIG.BASE_URL}/route`,
  },
  RINGBA: {
    CAMPAIGNS: `https://api.ringba.com/v2/${API_CONFIG.RINGBA_ACCOUNT_ID}/campaigns/ui?includestats=true&includeDI=true&includeRTB=true`,
    CAMPAIGN_DETAILS: (id) =>
      `https://api.ringba.com/v2/${API_CONFIG.RINGBA_ACCOUNT_ID}/campaigns/${id}`,
  },
  CALLGRID: {
    CAMPAIGNS: `${API_CONFIG.BASE_URL}/callgrid/campaigns`,
    MEDIA_BUYERS: (campaignId) =>
      `${API_CONFIG.BASE_URL}/callgrid/campaigns/${encodeURIComponent(campaignId)}/media-buyers`,
  },
  ACCOUNTING: {
    REVENUE: `${API_CONFIG.BASE_URL}/accounting/revenue/cached`,
    REVENUE_REFRESH: `${API_CONFIG.BASE_URL}/accounting/revenue`,
    REVENUE_REFRESH_STATUS: `${API_CONFIG.BASE_URL}/accounting/revenue/refresh-status`,
    COMPANIES: `${API_CONFIG.BASE_URL}/accounting/companies`,
    UPDATE_COMPANY: (accountID) =>
      `${API_CONFIG.BASE_URL}/accounting/companies/${encodeURIComponent(accountID)}`,
    /** Buyer name suggestions (Ringba PGNM). Same host as other accounting APIs; override with VITE_ACCOUNTING_RINGBA_BUYERS_URL for local backend. */
    RINGBA_PGNM_BUYERS:
      import.meta.env.VITE_ACCOUNTING_RINGBA_BUYERS_URL ||
      `${API_CONFIG.BASE_URL}/accounting/ringba/pgnm/buyers`,
    /** Resolve CallGrid organizationId from API key (server calls CallGrid). */
    CALLGRID_RESOLVE_ORG: `${API_CONFIG.BASE_URL}/accounting/callgrid/resolve-org`,
  },
  CALLGRID_ACCOUNTING: {
    REVENUE_CACHED: `${API_CONFIG.BASE_URL}/callgrid-accounting/revenue/cached`,
    REVENUE_REFRESH: `${API_CONFIG.BASE_URL}/callgrid-accounting/revenue`,
    REVENUE_REFRESH_STATUS: `${API_CONFIG.BASE_URL}/callgrid-accounting/revenue/refresh-status`,
    REVENUE_LIVE: `${API_CONFIG.BASE_URL}/callgrid-accounting/revenue`,
    BUYERS: `${API_CONFIG.BASE_URL}/callgrid-accounting/buyers`,
  },
  ROKU_LOGS: {
    LIST: `${API_CONFIG.BASE_URL}/roku-logs`,
  },
  STATE_PERFORMANCE: {
    CACHED: `${API_CONFIG.BASE_URL}/state-performance/cached`,
    REFRESH: `${API_CONFIG.BASE_URL}/state-performance/refresh`,
  },
  ROKU_AD_SPEND: {
    CACHED: `${API_CONFIG.BASE_URL}/roku-ad-spend/cached`,
  },
  REDTRACK: {
    TRAFFIC_CHANNELS: `${API_CONFIG.BASE_URL}/redtrack/traffic-channels`,
    TRAFFIC_CHANNELS_GROUPED: `${API_CONFIG.BASE_URL}/redtrack/traffic-channels?grouped=true`,
    OFFERS: `${API_CONFIG.BASE_URL}/redtrack/offers`,
    verifyGoogle: (id) =>
      `${API_CONFIG.BASE_URL}/redtrack/traffic-channels/${encodeURIComponent(id)}/verify-google`,
  },
};

// HTTP Headers
export const getAuthHeaders = () => {
  const token = localStorage.getItem("authToken");
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
};

export const getRingbaHeaders = () => ({
  Authorization: `Token ${API_CONFIG.RINGBA_API_TOKEN}`,
  "Content-Type": "application/json",
});
