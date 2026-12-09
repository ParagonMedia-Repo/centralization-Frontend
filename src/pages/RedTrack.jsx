import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { API_ENDPOINTS, getAuthHeaders } from "../config/api";

const ADS_ID_TRAILING_RE = /\((\d{3}-\d{3}-\d{4})\)$/;

function normalizeAdsDisplay(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 10) return "";
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function validateChannelName(title, isMcc) {
  const t = String(title || "").trim();
  if (!t) return "Channel name is required.";
  if (isMcc) {
    if (!t.startsWith("GG 2 - ")) {
      return 'MCC channels must start with "GG 2 - ".';
    }
  } else {
    if (t.startsWith("GG 2 - ")) {
      return 'Non-MCC channels must start with "GG - " (not "GG 2 - ").';
    }
    if (!t.startsWith("GG - ")) {
      return 'Non-MCC channels must start with "GG - ".';
    }
  }
  if (!ADS_ID_TRAILING_RE.test(t)) {
    return "Name must end with Google Ads Account ID in parentheses, e.g. (405-553-6254).";
  }
  return null;
}

function composeChannelTitle({ isMcc, org, bracketTag, adsId }) {
  const prefix = isMcc ? "GG 2" : "GG";
  const orgPart = String(org || "Paragon").trim() || "Paragon";
  const tag = String(bracketTag || "").trim();
  const adsDisplay = normalizeAdsDisplay(adsId);
  const middle = tag ? `${orgPart} - [${tag}]` : orgPart;
  const adsSuffix = adsDisplay ? ` (${adsDisplay})` : " (xxx-xxx-xxxx)";
  return `${prefix} - ${middle}${adsSuffix}`;
}

/** First 2 letters from bracket tag, else from channel title (simple MB initials). */
function deriveCampaignInitials(channelTitle, bracketTag) {
  const fromTag = (String(bracketTag || "").match(/[A-Za-z]/g) || []).slice(0, 2);
  if (fromTag.length >= 2) return fromTag.join("").toUpperCase();
  const bracket = String(channelTitle || "").match(/\[([^\]]*)\]/);
  const fromBracket = ((bracket && bracket[1]) || "").match(/[A-Za-z]/g) || [];
  if (fromBracket.length >= 2) {
    return fromBracket.slice(0, 2).join("").toUpperCase();
  }
  const letters = String(channelTitle || "").match(/[A-Za-z]/g) || [];
  return (letters.slice(0, 2).join("") || "XX").toUpperCase();
}

function redtrackEditUrl(id) {
  if (!id) return "";
  return `https://app.redtrack.io/sources/edit/${encodeURIComponent(id)}`;
}

function redtrackCampaignEditUrl(id) {
  if (!id) return "";
  return `https://app.redtrack.io/campaigns/edit/${encodeURIComponent(id)}`;
}

function channelTitle(ch) {
  return ch?.title || ch?.name || ch?.channelName || "—";
}

/** Canonical GG additional params (mirrors BE config/redtrackGgSubsTemplate.js). */
const GG_CHANNEL_PARAMS = [
  { alias: "campaign_name", value: "{CAMPAIGNNAME}", hint: "Campaign name" },
  { alias: "keyword", value: "{keyword}", hint: "Bidded keyword" },
  { alias: "match_type", value: "{matchtype}", hint: "Keyword match type" },
  { alias: "ad_group_id", value: "{adgroupid}", hint: "Ad group ID" },
  { alias: "ad_id", value: "{creative}", hint: "Creative ID" },
  { alias: "campaign_id", value: "{campaignid}", hint: "Campaign ID" },
  { alias: "device_type", value: "{device}", hint: "Device type" },
  { alias: "ad_position", value: "{adposition}", hint: "Ad position" },
  { alias: "network", value: "{network}", hint: "Network type" },
  { alias: "placement", value: "{placement}", hint: "Website placement" },
  { alias: "utm_source", value: "Google", hint: "Source" },
  { alias: "wbraid", value: "{wbraid}", hint: "hint" },
  { alias: "gbraid", value: "{gbraid}", hint: "hint" },
  { alias: "account", value: "{AD ACCOUNT NAME}", hint: "Account" },
  { alias: "channel", value: "{TRAFFICCHANNEL}", hint: "Traffic channel" },
  { alias: "mb", value: "{YOURINITIALS}", hint: "Media buyer initials" },
];

/** Canonical FB additional params (mirrors BE config/redtrackFbSubsTemplate.js). */
const FB_CHANNEL_PARAMS = [
  { alias: "ad_id", value: "{{ad.id}}", hint: "ad_id" },
  { alias: "ad_group_id", value: "{{adset.id}}", hint: "adset_id" },
  { alias: "campaign_id", value: "{{campaign.id}}", hint: "campaign_id" },
  { alias: "ad_name", value: "{{ad.name}}", hint: "ad_name" },
  { alias: "ad_group_name", value: "{{adset.name}}", hint: "adset_name" },
  { alias: "campaign_name", value: "{{campaign.name}}", hint: "campaign_name" },
  { alias: "placement", value: "{{placement}}", hint: "Placement" },
  {
    alias: "site_source_name",
    value: "{{site_source_name}}",
    hint: "Site source name",
  },
  { alias: "utm_source", value: "facebook", hint: "UTM source" },
  { alias: "utm_medium", value: "paid", hint: "UTM medium" },
  { alias: "fbclid", value: "", hint: "Facebook click ID" },
  { alias: "account", value: "{AD ACCOUNT NAME}", hint: "Account" },
  { alias: "channel", value: "{TRAFFIC CHANNEL}", hint: "Traffic channel" },
  { alias: "mb", value: "{YOUR INITIALS}", hint: "Media buyer initials" },
];

function channelParamsForPlatform(platform) {
  return platform === "facebook" ? FB_CHANNEL_PARAMS : GG_CHANNEL_PARAMS;
}

function normalizeEditChannelPlatform(raw) {
  const p = String(raw || "").toLowerCase();
  if (p.includes("facebook") || p === "fb") return "facebook";
  if (p.includes("google") || p === "gg" || p === "gg 2") return "google";
  return "google";
}

/**
 * Placeholder campaigns until GET /redtrack/campaigns is wired.
 * Lets filters / multi-select UI be exerciseable now.
 */
const SAMPLE_CAMPAIGNS = [
  {
    id: "camp-gg-1",
    name: "JH - GG - Paragon - [JH - PGNM - MEDI 8] - (405-553-6254)",
    platform: "google",
    offer: "CCW",
    offerId: "",
    tag: "Paragon",
    trafficChannel: "GG - Paragon - [JH - PGNM - MEDI 8] - (405-553-6254)",
    costModel: "CPC",
  },
  {
    id: "camp-gg-2",
    name: "NS - GG - Paragon - [NS - CCW 4] - (167-571-8609)",
    platform: "google",
    offer: "CCW",
    offerId: "",
    tag: "Paragon",
    trafficChannel: "GG - Paragon - [NS - CCW 4] - (167-571-8609)",
    costModel: "CPC",
  },
  {
    id: "camp-gg-3",
    name: "EL - GG - Elite - [EL - ELITE - MEDI 3] - (183-490-4747)",
    platform: "google",
    offer: "CCW",
    offerId: "",
    tag: "Elite",
    trafficChannel: "GG - Elite - [EL - ELITE - MEDI 3] - (183-490-4747)",
    costModel: "CPC",
  },
  {
    id: "camp-fb-1",
    name: "JH - FB - Paragon - [JH - CCW FB 1]",
    platform: "facebook",
    offer: "CCW",
    offerId: "",
    tag: "Paragon",
    trafficChannel: "FB - Paragon - [JH - CCW FB 1]",
    costModel: "CPC",
  },
  {
    id: "camp-fb-2",
    name: "NS - FB - Elite - [NS - ELITE FB 2]",
    platform: "facebook",
    offer: "CCW",
    offerId: "",
    tag: "Elite",
    trafficChannel: "FB - Elite - [NS - ELITE FB 2]",
    costModel: "CPA",
  },
];

function RedTrack() {
  const [isMcc, setIsMcc] = useState(false);
  const [org, setOrg] = useState("Paragon");
  const [bracketTag, setBracketTag] = useState("");
  const [adsId, setAdsId] = useState("");
  const [title, setTitle] = useState("GG - Paragon - (xxx-xxx-xxxx)");
  const [helpersDirtyCompose, setHelpersDirtyCompose] = useState(true);

  const [nameError, setNameError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);

  const [offers, setOffers] = useState([]);
  const [offersLoading, setOffersLoading] = useState(true);
  const [offerId, setOfferId] = useState("");

  /** Top-level page tabs: create | campaigns | channels */
  const [pageTab, setPageTab] = useState("create");

  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [grouped, setGrouped] = useState({
    google: [],
    facebook: [],
    other: [],
    counts: { google: 0, facebook: 0, other: 0 },
  });

  // Campaigns tab: individual edit + optional multi-select (create stays on Create tab)
  const [campaignFilterPlatform, setCampaignFilterPlatform] = useState("all");
  const [campaignFilterOffer, setCampaignFilterOffer] = useState("all");
  const [campaignFilterTag, setCampaignFilterTag] = useState("all");
  const [campaignSearch, setCampaignSearch] = useState("");
  const [campaignMultiMode, setCampaignMultiMode] = useState(false);
  const [selectedCampaignIds, setSelectedCampaignIds] = useState([]);
  const [editingCampaignId, setEditingCampaignId] = useState(null);

  const [editCampaignName, setEditCampaignName] = useState("");
  const [editCampaignCostModel, setEditCampaignCostModel] = useState("CPC");
  const [editCampaignTag, setEditCampaignTag] = useState("Paragon");
  const [editCampaignOffer, setEditCampaignOffer] = useState("");
  const [editCampaignChannel, setEditCampaignChannel] = useState("");

  // Multi-edit shared fields (apply to selected)
  const [multiCampaignTag, setMultiCampaignTag] = useState("");
  const [multiCampaignOffer, setMultiCampaignOffer] = useState("");
  const [multiCampaignCostModel, setMultiCampaignCostModel] = useState("");

  // Traffic Channel tab: bulk controls for ALL channels of a platform (not create / not single-edit)
  const [bulkPlatform, setBulkPlatform] = useState("google");
  const [bulkCostLevel, setBulkCostLevel] = useState("ad");
  const [bulkCostFrequency, setBulkCostFrequency] = useState("5");
  const [bulkCurrency, setBulkCurrency] = useState("USD");
  const [bulkClickRefId, setBulkClickRefId] = useState("{gclid}");
  const [bulkParamDraft, setBulkParamDraft] = useState(() =>
    channelParamsForPlatform("google").map((row) => ({ ...row })),
  );

  const bulkPlatformLabel = bulkPlatform === "facebook" ? "Facebook" : "Google";
  const bulkAlias = bulkPlatform === "facebook" ? "facebook" : "google";
  const bulkAffectedChannels =
    bulkPlatform === "facebook" ? grouped.facebook || [] : grouped.google || [];
  const bulkAffectedCount =
    bulkPlatform === "facebook"
      ? grouped.counts.facebook || 0
      : grouped.counts.google || 0;

  const applyBulkPlatform = (platform) => {
    const next = normalizeEditChannelPlatform(platform);
    setBulkPlatform(next);
    setBulkClickRefId(next === "facebook" ? "" : "{gclid}");
    setBulkParamDraft(
      channelParamsForPlatform(next).map((row) => ({ ...row })),
    );
  };

  const updateBulkParam = (index, field, value) => {
    setBulkParamDraft((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  };

  const resetBulkTemplate = () => {
    setBulkCostLevel("ad");
    setBulkCostFrequency("5");
    setBulkCurrency("USD");
    setBulkClickRefId(bulkPlatform === "facebook" ? "" : "{gclid}");
    setBulkParamDraft(
      channelParamsForPlatform(bulkPlatform).map((row) => ({ ...row })),
    );
  };

  const campaignOfferOptions = useMemo(() => {
    const fromOffers = offers
      .map((o) => o.title || o.name || "")
      .filter(Boolean);
    const fromSample = SAMPLE_CAMPAIGNS.map((c) => c.offer);
    return Array.from(new Set([...fromOffers, ...fromSample, "CCW"])).sort();
  }, [offers]);

  const filteredCampaigns = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return SAMPLE_CAMPAIGNS.filter((c) => {
      if (
        campaignFilterPlatform !== "all" &&
        c.platform !== campaignFilterPlatform
      ) {
        return false;
      }
      if (
        campaignFilterOffer !== "all" &&
        c.offer !== campaignFilterOffer
      ) {
        return false;
      }
      if (campaignFilterTag !== "all" && c.tag !== campaignFilterTag) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.trafficChannel || "").toLowerCase().includes(q)
      );
    });
  }, [
    campaignFilterPlatform,
    campaignFilterOffer,
    campaignFilterTag,
    campaignSearch,
  ]);

  const editingCampaign = useMemo(
    () =>
      SAMPLE_CAMPAIGNS.find((c) => c.id === editingCampaignId) || null,
    [editingCampaignId],
  );

  const openCampaignEditor = (campaign) => {
    setEditingCampaignId(campaign.id);
    setEditCampaignName(campaign.name);
    setEditCampaignCostModel(campaign.costModel || "CPC");
    setEditCampaignTag(campaign.tag || "Paragon");
    setEditCampaignOffer(campaign.offerId || campaign.offer || "");
    setEditCampaignChannel(campaign.trafficChannel || "");
    setCampaignMultiMode(false);
    setSelectedCampaignIds([]);
  };

  const closeCampaignEditor = () => {
    setEditingCampaignId(null);
    setEditCampaignName("");
    setEditCampaignCostModel("CPC");
    setEditCampaignTag("Paragon");
    setEditCampaignOffer("");
    setEditCampaignChannel("");
  };

  const toggleCampaignSelected = (id) => {
    setSelectedCampaignIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAllFiltered = () => {
    const ids = filteredCampaigns.map((c) => c.id);
    const allSelected =
      ids.length > 0 && ids.every((id) => selectedCampaignIds.includes(id));
    setSelectedCampaignIds(allSelected ? [] : ids);
  };

  const clearCampaignFilters = () => {
    setCampaignFilterPlatform("all");
    setCampaignFilterOffer("all");
    setCampaignFilterTag("all");
    setCampaignSearch("");
  };

  const selectedOffer = useMemo(
    () => offers.find((o) => o.id === offerId) || null,
    [offers, offerId],
  );
  const campaignInitials = useMemo(
    () => deriveCampaignInitials(title, bracketTag),
    [title, bracketTag],
  );
  const previewCampaignTitle = useMemo(() => {
    const t = String(title || "").trim();
    if (!t || t.includes("xxx-xxx-xxxx")) return "";
    const prefix = `${campaignInitials} - `;
    return t.startsWith(prefix) ? t : `${prefix}${t}`;
  }, [title, campaignInitials]);

  const applyCompose = useCallback(
    (next) => {
      const composed = composeChannelTitle({
        isMcc: next.isMcc ?? isMcc,
        org: next.org ?? org,
        bracketTag: next.bracketTag ?? bracketTag,
        adsId: next.adsId ?? adsId,
      });
      setTitle(composed);
      setNameError("");
    },
    [isMcc, org, bracketTag, adsId],
  );

  useEffect(() => {
    if (!helpersDirtyCompose) return;
    applyCompose({});
  }, [isMcc, org, bracketTag, adsId, helpersDirtyCompose, applyCompose]);

  const fetchChannels = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const res = await fetch(API_ENDPOINTS.REDTRACK.TRAFFIC_CHANNELS_GROUPED, {
        method: "GET",
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        if (res.status === 503) {
          toast.error(
            data.message ||
              data.error ||
              "RedTrack is not configured on the server (missing API key).",
          );
        }
        throw new Error(
          data.message || data.error || `Failed to load channels (${res.status})`,
        );
      }
      setGrouped({
        google: Array.isArray(data.google) ? data.google : [],
        facebook: Array.isArray(data.facebook) ? data.facebook : [],
        other: Array.isArray(data.other) ? data.other : [],
        counts: data.counts || {
          google: (data.google || []).length,
          facebook: (data.facebook || []).length,
          other: (data.other || []).length,
        },
      });
    } catch (err) {
      setListError(err.message || "Failed to load traffic channels.");
      setGrouped({
        google: [],
        facebook: [],
        other: [],
        counts: { google: 0, facebook: 0, other: 0 },
      });
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchChannels();
  }, [fetchChannels]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setOffersLoading(true);
      try {
        const res = await fetch(API_ENDPOINTS.REDTRACK.OFFERS, {
          method: "GET",
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          throw new Error(data.message || data.error || "Failed to load offers");
        }
        if (cancelled) return;
        const list = Array.isArray(data.offers) ? data.offers : [];
        setOffers(list);
        setOfferId((prev) => {
          if (prev && list.some((o) => o.id === prev)) return prev;
          const ccw = list.find((o) => /^ccw$/i.test(String(o.title || "")));
          return ccw?.id || list[0]?.id || "";
        });
      } catch (err) {
        if (!cancelled) {
          setOffers([]);
          toast.error(err.message || "Failed to load RedTrack offers.");
        }
      } finally {
        if (!cancelled) setOffersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMccToggle = (nextIsMcc) => {
    setIsMcc(nextIsMcc);
    setHelpersDirtyCompose(true);
    setResult(null);
    setFormError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");
    setResult(null);

    const feError = validateChannelName(title, isMcc);
    if (feError) {
      setNameError(feError);
      return;
    }
    if (!offerId) {
      setFormError("Select an offer for the campaign that will be created after Google connect.");
      return;
    }
    setNameError("");
    setSubmitting(true);

    try {
      const res = await fetch(API_ENDPOINTS.REDTRACK.TRAFFIC_CHANNELS, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          title: title.trim(),
          isMcc,
          platform: "google",
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || data.ok === false) {
        if (res.status === 400 || data.error === "invalid_channel_name") {
          setNameError(
            data.message || data.error || "Invalid channel name format.",
          );
          return;
        }
        if (res.status === 501 || data.error === "facebook_not_supported_yet") {
          setFormError("Facebook channel create is not available yet.");
          return;
        }
        if (res.status === 503) {
          const msg =
            data.message ||
            data.error ||
            "RedTrack is not configured on the server (missing API key).";
          toast.error(msg);
          setFormError(msg);
          return;
        }
        const upstream = data.upstreamError
          ? ` (${typeof data.upstreamError === "string" ? data.upstreamError : JSON.stringify(data.upstreamError)})`
          : "";
        throw new Error(
          `${data.message || data.error || `Create failed (${res.status})`}${upstream}`,
        );
      }

      setResult(data);
      setVerifyResult(null);
      toast.success("Google traffic channel created.");
      fetchChannels();
    } catch (err) {
      setFormError(err.message || "Failed to create traffic channel.");
    } finally {
      setSubmitting(false);
    }
  };

  const connectUrl = result?.googleConnect?.connectUrl || "";
  const oauthSteps = result?.googleConnect?.oauthInstructions?.steps || [];
  const oauthHint = result?.googleConnect?.oauthInstructions?.googleAccountHint;
  const adsDisplay =
    result?.googleConnect?.adsAccountDisplay ||
    result?.parsed?.adsAccountDisplay ||
    "";
  const mccDisplay = result?.googleConnect?.mccAccountDisplay || "";
  const sourceId = result?.channel?.id || "";

  const openConnect = () => {
    if (!connectUrl) return;
    window.open(connectUrl, "_blank", "noopener,noreferrer");
  };

  const copyText = async (value, label) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied.`);
    } catch {
      toast.error(`Could not copy ${label}.`);
    }
  };

  const copyConnectUrl = async () => {
    await copyText(connectUrl, "RedTrack link");
  };

  const handleVerifyGoogle = async () => {
    if (!sourceId) return;
    setVerifying(true);
    setVerifyResult(null);
    try {
      const res = await fetch(API_ENDPOINTS.REDTRACK.verifyGoogle(sourceId), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          isMcc,
          adsAccountId: result?.parsed?.adsAccountId || adsDisplay,
          mccAccountId: result?.googleConnect?.mccAccountId || undefined,
          createCampaign: true,
          offerId: offerId || undefined,
          offerName: selectedOffer?.title || undefined,
          initials: campaignInitials || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(
          data.message || data.error || `Verify failed (${res.status})`,
        );
      }
      setVerifyResult(data);
      if (!data.connected) {
        toast.warning(
          "Google not connected yet — finish Sign in with Google in RedTrack.",
        );
      } else if (data.campaignCreate?.ok && data.campaignCreate?.campaignId) {
        toast.success(
          data.campaignCreate.reused
            ? `Connected — campaign ${data.campaignCreate.campaignId}`
            : `Connected — created campaign ${data.campaignCreate.campaignId}`,
        );
      } else if (data.campaignCreate?.ok === false) {
        toast.error(
          data.campaignCreate.message ||
            "Google connected, but campaign create failed.",
        );
      } else {
        toast.success("Google connection confirmed on this channel.");
      }
    } catch (err) {
      toast.error(err.message || "Could not verify Google connection.");
    } finally {
      setVerifying(false);
    }
  };

  const resetForm = () => {
    setResult(null);
    setVerifyResult(null);
    setFormError("");
    setNameError("");
  };

  const inputClass =
    "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:cursor-not-allowed disabled:bg-gray-100";

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="text-3xl font-bold text-gray-900">RedTrack</h1>
          <p className="mt-2 text-gray-600">
            Create Google (GG / GG 2) traffic channels via our backend. Facebook
            create is not available yet.
          </p>

          <div className="mt-6 flex flex-wrap gap-2 border-b border-gray-200">
            {[
              { key: "create", label: "Create" },
              { key: "campaigns", label: "Campaigns" },
              { key: "channels", label: "Traffic channels" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setPageTab(tab.key)}
                className={`border-b-2 px-3 pb-2 text-sm font-medium ${
                  pageTab === tab.key
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {pageTab === "create" && (
        <div className="mb-8 rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <h2 className="text-xl font-semibold text-gray-900">
            Create Google traffic channel
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Backend saves the channel name + GG additional params, then returns
            a RedTrack deep link for Sign in with Google.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <span className="mb-2 block text-sm font-medium text-gray-700">
                Platform
              </span>
              <div className="inline-flex overflow-hidden rounded-lg border border-gray-300">
                <button
                  type="button"
                  className="bg-gray-900 px-4 py-2 text-sm font-medium text-white"
                >
                  Google
                </button>
                <button
                  type="button"
                  disabled
                  title="Coming soon"
                  className="cursor-not-allowed bg-gray-100 px-4 py-2 text-sm font-medium text-gray-400"
                >
                  Facebook (Coming soon)
                </button>
              </div>
            </div>

            <div>
              <span className="mb-2 block text-sm font-medium text-gray-700">
                Account type
              </span>
              <div className="inline-flex overflow-hidden rounded-lg border border-gray-300">
                <button
                  type="button"
                  onClick={() => handleMccToggle(false)}
                  className={`px-4 py-2 text-sm font-medium ${
                    !isMcc
                      ? "bg-gray-900 text-white"
                      : "bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  Non-MCC (GG)
                </button>
                <button
                  type="button"
                  onClick={() => handleMccToggle(true)}
                  className={`px-4 py-2 text-sm font-medium ${
                    isMcc
                      ? "bg-gray-900 text-white"
                      : "bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  MCC (GG 2)
                </button>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {isMcc
                  ? 'Name must start with "GG 2 - " and end with (xxx-xxx-xxxx).'
                  : 'Name must start with "GG - " and end with (xxx-xxx-xxxx).'}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="rt-org"
                  className="mb-1 block text-sm font-medium text-gray-700"
                >
                  Org
                </label>
                <input
                  id="rt-org"
                  type="text"
                  value={org}
                  onChange={(e) => {
                    setOrg(e.target.value);
                    setHelpersDirtyCompose(true);
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="rt-bracket"
                  className="mb-1 block text-sm font-medium text-gray-700"
                >
                  Bracket tag
                </label>
                <input
                  id="rt-bracket"
                  type="text"
                  placeholder="JH - PGNM - MEDI 8"
                  value={bracketTag}
                  onChange={(e) => {
                    setBracketTag(e.target.value);
                    setHelpersDirtyCompose(true);
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="rt-ads"
                  className="mb-1 block text-sm font-medium text-gray-700"
                >
                  Ads Account ID
                </label>
                <input
                  id="rt-ads"
                  type="text"
                  placeholder="405-553-6254"
                  value={adsId}
                  onChange={(e) => {
                    setAdsId(e.target.value);
                    setHelpersDirtyCompose(true);
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="rt-offer"
                className="mb-1 block text-sm font-medium text-gray-700"
              >
                Offer (for campaign after Google connect)
              </label>
              <select
                id="rt-offer"
                value={offerId}
                onChange={(e) => setOfferId(e.target.value)}
                disabled={offersLoading || offers.length === 0}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-100"
              >
                {offersLoading && <option value="">Loading offers…</option>}
                {!offersLoading && offers.length === 0 && (
                  <option value="">No offers found</option>
                )}
                {!offersLoading &&
                  offers.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Used when you click “I’ve connected Google — create campaign”.
                Default preference: CCW when available.
              </p>
            </div>

            <div>
              <label
                htmlFor="rt-title"
                className="mb-1 block text-sm font-medium text-gray-700"
              >
                Channel name
              </label>
              <input
                id="rt-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setHelpersDirtyCompose(false);
                  setTitle(e.target.value);
                  setNameError("");
                }}
                className={`w-full rounded-lg border px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 ${
                  nameError
                    ? "border-red-400 focus:border-red-500 focus:ring-red-500"
                    : "border-gray-300 focus:border-blue-500 focus:ring-blue-500"
                }`}
                placeholder={
                  isMcc
                    ? "GG 2 - Paragon - [NS - CCW 1] - (388-500-7144)"
                    : "GG - Paragon - [JH - PGNM - MEDI 8] - (405-553-6254)"
                }
              />
              {nameError && (
                <p className="mt-1 text-sm text-red-600">{nameError}</p>
              )}
              {previewCampaignTitle && (
                <p className="mt-2 text-xs text-gray-600">
                  Campaign name preview:{" "}
                  <span className="font-mono text-gray-900">
                    {previewCampaignTitle}
                  </span>
                  {" · "}
                  Tag:{" "}
                  <span className="font-medium">
                    {/elite/i.test(title) ? "Elite" : "Paragon"}
                  </span>
                </p>
              )}
            </div>

            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {formError}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Creating…" : "Create channel"}
              </button>
              {result && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Create another
                </button>
              )}
            </div>
          </form>

          {result?.ok && (
            <div className="mt-8 rounded-xl border border-green-200 bg-green-50 p-6">
              <h3 className="text-lg font-semibold text-green-900">
                Channel created
              </h3>
              <p className="mt-1 text-sm text-green-800">
                {result.channel?.title || result.parsed?.title || title} — name
                and additional params saved
                {result.save?.stepsCompleted?.length
                  ? ` (${result.save.stepsCompleted.join(", ")})`
                  : ""}
                .
              </p>

              <dl className="mt-4 grid gap-3 text-sm text-green-900 sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-green-700">
                    Ads Customer ID (paste in RedTrack after Google login)
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono">
                      {adsDisplay || "—"}
                    </span>
                    {adsDisplay && (
                      <button
                        type="button"
                        onClick={() => copyText(adsDisplay, "Ads Customer ID")}
                        className="rounded border border-green-300 bg-white px-2 py-0.5 text-xs text-green-900 hover:bg-green-100"
                      >
                        Copy
                      </button>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-green-700">
                    MCC Account ID (optional)
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono">
                      {mccDisplay ||
                        (result.googleConnect?.mccLookup?.ok === false
                          ? "Lookup unavailable — leave blank unless you know it"
                          : "— leave blank unless needed")}
                    </span>
                    {mccDisplay && (
                      <button
                        type="button"
                        onClick={() => copyText(mccDisplay, "MCC Account ID")}
                        className="rounded border border-green-300 bg-white px-2 py-0.5 text-xs text-green-900 hover:bg-green-100"
                      >
                        Copy
                      </button>
                    )}
                  </dd>
                </div>
              </dl>

              {oauthHint && (
                <p className="mt-4 text-sm font-medium text-green-900">
                  {oauthHint}
                </p>
              )}

              {oauthSteps.length > 0 && (
                <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-green-900">
                  {oauthSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              )}

              <p className="mt-4 text-xs text-green-800">
                Google login cannot be completed inside the portal (RedTrack
                blocks iframes). Ads / MCC boxes in RedTrack stay locked until
                you Sign in with Google — then paste the IDs above and Save.
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={openConnect}
                  disabled={!connectUrl}
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Open RedTrack → Sign in with Google
                </button>
                <button
                  type="button"
                  onClick={copyConnectUrl}
                  disabled={!connectUrl}
                  className="rounded-lg border border-green-300 bg-white px-5 py-2.5 text-sm font-medium text-green-900 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Copy connect URL
                </button>
                <button
                  type="button"
                  onClick={handleVerifyGoogle}
                  disabled={!sourceId || verifying}
                  className="rounded-lg border border-blue-300 bg-white px-5 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {verifying
                    ? "Finishing…"
                    : "I’ve connected Google — create campaign"}
                </button>
              </div>

              {verifyResult && (
                <div
                  className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
                    verifyResult.connected
                      ? "border-green-400 bg-white text-green-900"
                      : "border-amber-300 bg-amber-50 text-amber-950"
                  }`}
                >
                  <p className="font-medium">
                    {verifyResult.connected
                      ? "Connected"
                      : "Not connected yet"}
                  </p>
                  <p className="mt-1">{verifyResult.message}</p>

                  {verifyResult.campaignCreate?.ok &&
                    verifyResult.campaignCreate?.campaignId && (
                      <div className="mt-3 space-y-3 rounded-lg border border-green-300 bg-green-50/80 p-3">
                        <p className="font-medium">
                          {verifyResult.campaignCreate.reused
                            ? "Existing campaign"
                            : "Campaign created"}
                          {verifyResult.campaignCreate.title
                            ? ` — ${verifyResult.campaignCreate.title}`
                            : ""}
                        </p>
                        <div className="rounded-lg border border-green-400 bg-white p-3">
                          <p className="text-xs font-medium uppercase tracking-wide text-green-700">
                            Campaign ID (give this to the media buyer)
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <code className="break-all font-mono text-sm text-gray-900">
                              {verifyResult.campaignCreate.campaignId}
                            </code>
                            <button
                              type="button"
                              onClick={() =>
                                copyText(
                                  verifyResult.campaignCreate.campaignId,
                                  "Campaign ID",
                                )
                              }
                              className="rounded border border-green-300 bg-green-50 px-2 py-0.5 text-xs text-green-900 hover:bg-green-100"
                            >
                              Copy ID
                            </button>
                            {(verifyResult.campaignCreate.campaignEditUrl ||
                              redtrackCampaignEditUrl(
                                verifyResult.campaignCreate.campaignId,
                              )) && (
                              <a
                                href={
                                  verifyResult.campaignCreate.campaignEditUrl ||
                                  redtrackCampaignEditUrl(
                                    verifyResult.campaignCreate.campaignId,
                                  )
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-medium text-blue-700 hover:text-blue-900"
                              >
                                Open in RedTrack
                              </a>
                            )}
                          </div>
                        </div>
                        {verifyResult.campaignCreate.offerName && (
                          <p className="text-xs text-green-800">
                            Offer: {verifyResult.campaignCreate.offerName}
                            {verifyResult.campaignCreate.tag
                              ? ` · Tag: ${verifyResult.campaignCreate.tag}`
                              : ""}
                          </p>
                        )}
                        {verifyResult.campaignCreate.trackbackUrl && (
                          <div className="flex flex-wrap items-start gap-2">
                            <span className="text-xs text-green-800">
                              Click URL
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                copyText(
                                  verifyResult.campaignCreate.trackbackUrl,
                                  "Click URL",
                                )
                              }
                              className="rounded border border-green-300 bg-white px-2 py-0.5 text-xs text-green-900 hover:bg-green-100"
                            >
                              Copy click URL
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                  {verifyResult.campaignCreate?.ok === false && (
                    <p className="mt-2 text-xs text-red-700">
                      Campaign create failed:{" "}
                      {verifyResult.campaignCreate.message}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {pageTab === "campaigns" && (
          <div className="space-y-8">
            <div className="rounded-2xl border border-blue-100 bg-blue-50 px-5 py-4 text-sm text-blue-900">
              <p className="font-medium">Create vs edit</p>
              <p className="mt-1 text-blue-800">
                New campaigns still come from the{" "}
                <button
                  type="button"
                  onClick={() => setPageTab("create")}
                  className="font-medium underline hover:text-blue-950"
                >
                  Create
                </button>{" "}
                tab (after Google connect → verify). This tab is for editing
                existing campaigns — one at a time, or several at once via
                filters + multi-select.
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    Campaigns
                  </h2>
                  <p className="mt-1 text-sm text-gray-600">
                    Filter, then edit one campaign — or turn on multi-select to
                    apply shared fields to many.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCampaignMultiMode((v) => !v);
                      setSelectedCampaignIds([]);
                      if (!campaignMultiMode) closeCampaignEditor();
                    }}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                      campaignMultiMode
                        ? "bg-gray-900 text-white"
                        : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    {campaignMultiMode ? "Multi-select on" : "Multi-select"}
                  </button>
                  <button
                    type="button"
                    disabled
                    title="Coming soon — live RedTrack campaign list"
                    className="cursor-not-allowed rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-400"
                  >
                    Refresh
                  </button>
                </div>
              </div>

              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500">
                    Platform
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: "all", label: "All" },
                      { key: "google", label: "Google" },
                      { key: "facebook", label: "Facebook" },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setCampaignFilterPlatform(opt.key)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                          campaignFilterPlatform === opt.key
                            ? "bg-gray-900 text-white"
                            : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500">
                    Offer
                  </label>
                  <select
                    value={campaignFilterOffer}
                    onChange={(e) => setCampaignFilterOffer(e.target.value)}
                    className={inputClass}
                  >
                    <option value="all">All offers</option>
                    {campaignOfferOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500">
                    Tag
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: "all", label: "All" },
                      { key: "Paragon", label: "Paragon" },
                      { key: "Elite", label: "Elite" },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setCampaignFilterTag(opt.key)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          campaignFilterTag === opt.key
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500">
                    Search
                  </label>
                  <input
                    type="text"
                    value={campaignSearch}
                    onChange={(e) => setCampaignSearch(e.target.value)}
                    placeholder="Name, id, channel…"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                <span>
                  Showing {filteredCampaigns.length} of {SAMPLE_CAMPAIGNS.length}{" "}
                  sample campaigns (API later)
                </span>
                <button
                  type="button"
                  onClick={clearCampaignFilters}
                  className="font-medium text-blue-600 hover:text-blue-800"
                >
                  Clear filters
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      {campaignMultiMode && (
                        <th className="px-3 py-3 text-left">
                          <input
                            type="checkbox"
                            checked={
                              filteredCampaigns.length > 0 &&
                              filteredCampaigns.every((c) =>
                                selectedCampaignIds.includes(c.id),
                              )
                            }
                            onChange={toggleSelectAllFiltered}
                            aria-label="Select all filtered"
                          />
                        </th>
                      )}
                      <th className="px-4 py-3 text-left font-medium text-gray-500">
                        Name
                      </th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500">
                        Platform
                      </th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500">
                        Offer
                      </th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500">
                        Tag
                      </th>
                      <th className="px-4 py-3 text-right font-medium text-gray-500">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {filteredCampaigns.length === 0 ? (
                      <tr>
                        <td
                          colSpan={campaignMultiMode ? 6 : 5}
                          className="px-4 py-8 text-center text-sm text-gray-500"
                        >
                          No campaigns match these filters.
                        </td>
                      </tr>
                    ) : (
                      filteredCampaigns.map((c) => {
                        const href = redtrackCampaignEditUrl(c.id);
                        const isEditing = editingCampaignId === c.id;
                        return (
                          <tr
                            key={c.id}
                            className={
                              isEditing || selectedCampaignIds.includes(c.id)
                                ? "bg-blue-50/60"
                                : undefined
                            }
                          >
                            {campaignMultiMode && (
                              <td className="px-3 py-3">
                                <input
                                  type="checkbox"
                                  checked={selectedCampaignIds.includes(c.id)}
                                  onChange={() => toggleCampaignSelected(c.id)}
                                  aria-label={`Select ${c.name}`}
                                />
                              </td>
                            )}
                            <td className="max-w-xs px-4 py-3 text-gray-900">
                              <div className="truncate font-medium" title={c.name}>
                                {c.name}
                              </div>
                              <div className="mt-0.5 font-mono text-xs text-gray-500">
                                {c.id}
                              </div>
                            </td>
                            <td className="px-4 py-3 capitalize text-gray-600">
                              {c.platform}
                            </td>
                            <td className="px-4 py-3 text-gray-600">{c.offer}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                                  c.tag === "Elite"
                                    ? "bg-purple-100 text-purple-800"
                                    : "bg-blue-100 text-blue-800"
                                }`}
                              >
                                {c.tag}
                              </span>
                            </td>
                            <td className="space-x-3 px-4 py-3 text-right">
                              {!campaignMultiMode && (
                                <button
                                  type="button"
                                  onClick={() => openCampaignEditor(c)}
                                  className="text-blue-600 hover:text-blue-800"
                                >
                                  {isEditing ? "Editing" : "Edit"}
                                </button>
                              )}
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-gray-600 hover:text-gray-900"
                                >
                                  Open
                                </a>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {campaignMultiMode && (
              <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
                <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-gray-900">
                      Edit selected campaigns
                    </h2>
                    <p className="mt-1 text-sm text-gray-600">
                      Only filled fields are applied. Leave a field blank to
                      skip it. Names / channels stay per-campaign.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled
                    title="Coming soon"
                    className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                  >
                    Apply to {selectedCampaignIds.length} selected
                  </button>
                </div>

                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  {selectedCampaignIds.length === 0
                    ? "Select campaigns in the table (use filters first if you want a subset)."
                    : `${selectedCampaignIds.length} campaign${
                        selectedCampaignIds.length === 1 ? "" : "s"
                      } selected for shared updates.`}
                </div>

                <div className="mt-6 grid gap-5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Set tag
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setMultiCampaignTag("")}
                        className={`rounded-full px-3 py-1 text-sm font-medium ${
                          multiCampaignTag === ""
                            ? "bg-gray-900 text-white"
                            : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        No change
                      </button>
                      {["Paragon", "Elite"].map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setMultiCampaignTag(tag)}
                          className={`rounded-full px-3 py-1 text-sm font-medium ${
                            multiCampaignTag === tag
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Set offer
                    </label>
                    <select
                      value={multiCampaignOffer}
                      onChange={(e) => setMultiCampaignOffer(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">No change</option>
                      {(offers.length
                        ? offers
                        : campaignOfferOptions.map((title) => ({
                            id: title,
                            title,
                          }))
                      ).map((o) => (
                        <option
                          key={o.id || o.title}
                          value={o.id || o.title || ""}
                        >
                          {o.title || o.name || o.id}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Set cost model
                    </label>
                    <select
                      value={multiCampaignCostModel}
                      onChange={(e) =>
                        setMultiCampaignCostModel(e.target.value)
                      }
                      className={inputClass}
                    >
                      <option value="">No change</option>
                      {["CPC", "CPA", "CPM", "CPS", "CPI", "REVSHARE"].map(
                        (model) => (
                          <option key={model} value={model}>
                            {model}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                </div>

                <div className="mt-8 flex justify-end gap-3 border-t border-gray-100 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCampaignIds([]);
                      setMultiCampaignTag("");
                      setMultiCampaignOffer("");
                      setMultiCampaignCostModel("");
                    }}
                    className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    Clear selection
                  </button>
                  <button
                    type="button"
                    disabled
                    title="Coming soon"
                    className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                  >
                    Apply to {selectedCampaignIds.length} selected
                  </button>
                </div>
              </div>
            )}

            {!campaignMultiMode && editingCampaign && (
              <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
                <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-gray-900">
                      Edit campaign
                    </h2>
                    <p className="mt-1 text-sm text-gray-600">
                      Individual campaign settings. Pattern:{" "}
                      <span className="font-mono text-xs">
                        {"{INITIAL} - {TRAFFIC CHANNEL}"}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled
                    title="Coming soon"
                    className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                  >
                    Save Changes
                  </button>
                </div>

                <div className="mt-6 space-y-5">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Campaign ID
                    </label>
                    <input
                      type="text"
                      disabled
                      value={editingCampaign.id}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Name
                    </label>
                    <input
                      type="text"
                      value={editCampaignName}
                      onChange={(e) => setEditCampaignName(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Traffic Channel
                    </label>
                    <input
                      type="text"
                      value={editCampaignChannel}
                      onChange={(e) => setEditCampaignChannel(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Campaign Cost
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {["CPC", "CPA", "CPM", "CPS", "CPI", "REVSHARE"].map(
                        (model) => (
                          <button
                            key={model}
                            type="button"
                            onClick={() => setEditCampaignCostModel(model)}
                            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                              editCampaignCostModel === model
                                ? "bg-gray-900 text-white"
                                : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                            }`}
                          >
                            {model}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Tag
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {["Paragon", "Elite"].map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setEditCampaignTag(tag)}
                          className={`rounded-full px-3 py-1 text-sm font-medium ${
                            editCampaignTag === tag
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Offer
                    </label>
                    <select
                      value={editCampaignOffer}
                      onChange={(e) => setEditCampaignOffer(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Select offer…</option>
                      {(offers.length
                        ? offers
                        : campaignOfferOptions.map((title) => ({
                            id: title,
                            title,
                          }))
                      ).map((o) => (
                        <option
                          key={o.id || o.title}
                          value={o.id || o.title || ""}
                        >
                          {o.title || o.name || o.id}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Redirect type
                    </label>
                    <input
                      type="text"
                      disabled
                      defaultValue="Double meta refresh with hidden referrer"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      S2S Postback URL
                    </label>
                    <input
                      type="text"
                      disabled
                      placeholder="Loaded from campaign (coming soon)"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="mt-8 flex justify-end gap-3 border-t border-gray-100 pt-4">
                  <button
                    type="button"
                    onClick={closeCampaignEditor}
                    className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled
                    title="Coming soon"
                    className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {pageTab === "channels" && (
          <div className="space-y-8">
            <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
              <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    Traffic channel controls
                  </h2>
                  <p className="mt-1 text-sm text-gray-600">
                    Edit shared settings once for a platform. Apply updates{" "}
                    <span className="font-medium text-gray-800">
                      every {bulkPlatformLabel} traffic channel
                    </span>{" "}
                    — this is not create, and not single-channel edit.
                  </p>
                </div>
                <button
                  type="button"
                  disabled
                  title="Coming soon — will sync template to all channels of this platform"
                  className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                >
                  Apply to all {bulkPlatformLabel}
                </button>
              </div>

              <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {listLoading ? (
                  <>Loading channel count…</>
                ) : (
                  <>
                    Selecting <strong>{bulkPlatformLabel}</strong> targets{" "}
                    <strong>{bulkAffectedCount}</strong> channel
                    {bulkAffectedCount === 1 ? "" : "s"}. Parameter edits below
                    will push to all of them when Apply is wired.
                  </>
                )}
              </div>

              <div className="mt-6 space-y-5">
                <div>
                  <span className="mb-2 block text-sm font-medium text-gray-700">
                    Control platform
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {[
                      {
                        key: "google",
                        label: `Google (${grouped.counts.google || 0})`,
                      },
                      {
                        key: "facebook",
                        label: `Facebook (${grouped.counts.facebook || 0})`,
                      },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => applyBulkPlatform(opt.key)}
                        className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                          bulkPlatform === opt.key
                            ? "bg-gray-900 text-white"
                            : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    Alias Channel
                  </label>
                  <input
                    type="text"
                    disabled
                    value={bulkAlias}
                    className={inputClass}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Cost Update Depth
                    </label>
                    <select
                      value={bulkCostLevel}
                      onChange={(e) => setBulkCostLevel(e.target.value)}
                      className={inputClass}
                    >
                      <option value="ad">Ad level</option>
                      <option value="adgroup">Ad group level</option>
                      <option value="campaign">Campaign level</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Cost Update Frequency
                    </label>
                    <select
                      value={bulkCostFrequency}
                      onChange={(e) => setBulkCostFrequency(e.target.value)}
                      className={inputClass}
                    >
                      <option value="5">5 minutes</option>
                      <option value="15">15 minutes</option>
                      <option value="60">1 hour</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Currency
                    </label>
                    <select
                      value={bulkCurrency}
                      onChange={(e) => setBulkCurrency(e.target.value)}
                      className={inputClass}
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Click Ref ID
                    </label>
                    <input
                      type="text"
                      value={bulkClickRefId}
                      onChange={(e) => setBulkClickRefId(e.target.value)}
                      placeholder={
                        bulkPlatform === "facebook"
                          ? "fbclid / leave blank"
                          : "{gclid}"
                      }
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                    <label className="text-sm font-medium text-gray-700">
                      Shared additional parameters (
                      {bulkPlatform === "facebook" ? "FB" : "GG"} template)
                    </label>
                    <button
                      type="button"
                      onClick={resetBulkTemplate}
                      className="text-xs font-medium text-blue-600 hover:text-blue-800"
                    >
                      Reset to canonical template
                    </button>
                  </div>
                  <p className="mb-2 text-xs text-gray-500">
                    Same template is applied to every {bulkPlatformLabel}{" "}
                    channel (names stay unique per channel).
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-gray-200">
                    <table className="min-w-full divide-y divide-gray-200 text-xs">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium text-gray-500">
                            Parameter
                          </th>
                          <th className="px-3 py-2 text-left font-medium text-gray-500">
                            Macro / token
                          </th>
                          <th className="px-3 py-2 text-left font-medium text-gray-500">
                            Name / Description
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 bg-white">
                        {bulkParamDraft.map((row, index) => (
                          <tr key={`${bulkPlatform}-${row.alias}-${index}`}>
                            <td className="px-3 py-2 align-middle">
                              <input
                                type="text"
                                value={row.alias}
                                onChange={(e) =>
                                  updateBulkParam(index, "alias", e.target.value)
                                }
                                className="w-full min-w-[7rem] rounded border border-gray-200 bg-white px-2 py-1 font-mono text-xs text-gray-800 focus:border-blue-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2 align-middle">
                              <input
                                type="text"
                                value={row.value}
                                onChange={(e) =>
                                  updateBulkParam(index, "value", e.target.value)
                                }
                                className="w-full min-w-[9rem] rounded border border-gray-200 bg-white px-2 py-1 font-mono text-xs text-gray-800 focus:border-blue-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2 align-middle">
                              <input
                                type="text"
                                value={row.hint || ""}
                                onChange={(e) =>
                                  updateBulkParam(index, "hint", e.target.value)
                                }
                                className="w-full min-w-[8rem] rounded border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 focus:border-blue-500 focus:outline-none"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="mt-8 flex justify-end gap-3 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={resetBulkTemplate}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Reset
                </button>
                <button
                  type="button"
                  disabled
                  title="Coming soon — will sync template to all channels of this platform"
                  className="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"
                >
                  Apply to all {bulkPlatformLabel} ({bulkAffectedCount})
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    Affected {bulkPlatformLabel} channels
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    These channels receive the shared template above. Open in
                    RedTrack to inspect one; edits here are platform-wide.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchChannels}
                  disabled={listLoading}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {listLoading ? "Loading…" : "Refresh"}
                </button>
              </div>

              {listError && (
                <p className="mb-3 text-sm text-red-600">{listError}</p>
              )}

              {listLoading ? (
                <p className="text-sm text-gray-500">Loading channels…</p>
              ) : bulkAffectedChannels.length === 0 ? (
                <p className="text-sm text-gray-500">
                  No {bulkPlatformLabel} channels found.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="min-w-full divide-y divide-gray-200 text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left font-medium text-gray-500">
                          Title
                        </th>
                        <th className="px-4 py-3 text-left font-medium text-gray-500">
                          ID
                        </th>
                        <th className="px-4 py-3 text-right font-medium text-gray-500">
                          RedTrack
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {bulkAffectedChannels.map((ch) => {
                        const id = ch.id || ch._id || "";
                        const href = redtrackEditUrl(id);
                        const title = channelTitle(ch);
                        return (
                          <tr key={id || title}>
                            <td className="px-4 py-3 text-gray-900">{title}</td>
                            <td className="px-4 py-3 font-mono text-xs text-gray-600">
                              {id || "—"}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:text-blue-800"
                                >
                                  Open
                                </a>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default RedTrack;
