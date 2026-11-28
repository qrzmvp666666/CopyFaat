import Script from "next/script";

export function AnalyticsScript() {
	const websiteId =
		process.env.MARKETING_TALIVIA_WEBSITE_ID || "acadb881-e75f-4129-9a78-4b930a9e3db4";
	const domain =
		process.env.MARKETING_TALIVIA_DOMAIN || "unwandering-paradisaical-marietta.ngrok-free.dev";

	return (
		<Script
			src="https://talivia.com/script.js"
			data-website-id={websiteId}
			data-domain={domain}
			strategy="afterInteractive"
		/>
	);
}
