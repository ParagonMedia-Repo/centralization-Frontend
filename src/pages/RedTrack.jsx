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

function redtrackEditUrl(id) {
  if (!id) return "";
  return `https://app.redtrack.io/sources/edit/${encodeURIComponent(id)}`;
}

function channelTitle(ch) {
  return ch?.title || ch?.name || ch?.channelName || "—";
}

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

  const [listTab, setListTab] = useState("google");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [grouped, setGrouped] = useState({
    google: [],
    facebook: [],
    other: [],
    counts: { google: 0, facebook: 0, other: 0 },
  });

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

  const listChannels = useMemo(() => {
    if (listTab === "facebook") return grouped.facebook;
    if (listTab === "other") return grouped.other;
    return grouped.google;
  }, [listTab, grouped]);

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

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="text-3xl font-bold text-gray-900">RedTrack</h1>
          <p className="mt-2 text-gray-600">
            Create Google (GG / GG 2) traffic channels via our backend. Facebook
            create is not available yet.
          </p>
        </div>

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
                      <div className="mt-3 space-y-2 rounded-lg border border-green-300 bg-green-50/80 p-3">
                        <p className="font-medium">
                          {verifyResult.campaignCreate.reused
                            ? "Existing campaign"
                            : "Campaign created"}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-green-800">
                            Campaign ID
                          </span>
                          <code className="rounded bg-white px-2 py-0.5 font-mono text-xs">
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
                            className="rounded border border-green-300 bg-white px-2 py-0.5 text-xs text-green-900 hover:bg-green-100"
                          >
                            Copy
                          </button>
                        </div>
                        {verifyResult.campaignCreate.offerName && (
                          <p className="text-xs text-green-800">
                            Offer: {verifyResult.campaignCreate.offerName}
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

        <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-gray-900">
              Traffic channels
            </h2>
            <button
              type="button"
              onClick={fetchChannels}
              disabled={listLoading}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {listLoading ? "Loading…" : "Refresh"}
            </button>
          </div>

          <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-200">
            {[
              { key: "google", label: `Google (${grouped.counts.google || 0})` },
              {
                key: "facebook",
                label: `Facebook (${grouped.counts.facebook || 0})`,
              },
              { key: "other", label: `Other (${grouped.counts.other || 0})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setListTab(tab.key)}
                className={`border-b-2 px-3 pb-2 text-sm font-medium ${
                  listTab === tab.key
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {listError && (
            <p className="mb-3 text-sm text-red-600">{listError}</p>
          )}

          {listLoading ? (
            <p className="text-sm text-gray-500">Loading channels…</p>
          ) : listChannels.length === 0 ? (
            <p className="text-sm text-gray-500">No channels in this group.</p>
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
                    <th className="px-4 py-3 text-left font-medium text-gray-500">
                      Platform
                    </th>
                    <th className="px-4 py-3 text-right font-medium text-gray-500">
                      RedTrack
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {listChannels.map((ch) => {
                    const id = ch.id || ch._id || "";
                    const href = redtrackEditUrl(id);
                    return (
                      <tr key={id || channelTitle(ch)}>
                        <td className="px-4 py-3 text-gray-900">
                          {channelTitle(ch)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-gray-600">
                          {id || "—"}
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {ch.platform || listTab}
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
    </div>
  );
}

export default RedTrack;
