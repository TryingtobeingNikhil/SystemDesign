/**
 * Normalized company names. `aliases` are the exact labels found in the reference catalog audit.
 * A company appearing here is NOT a claim that it asks any question; claims live in attribution data
 * with an evidence status. "Some FAANG" is deliberately not a company: it maps to the unknown state.
 */
export interface Company { id: string; name: string; aliases: string[] }

export const companies: Company[] = [
  { id: 'adp', name: 'ADP', aliases: ['ADP'] },
  { id: 'affirm', name: 'Affirm', aliases: ['Affirm'] },
  { id: 'airbnb', name: 'Airbnb', aliases: ['Airbnb'] },
  { id: 'amazon', name: 'Amazon', aliases: ['Amazon'] },
  { id: 'apple', name: 'Apple', aliases: ['Apple'] },
  { id: 'atlassian', name: 'Atlassian', aliases: ['Atlassian'] },
  { id: 'avalara', name: 'Avalara', aliases: ['Avalara'] },
  { id: 'bloomberg', name: 'Bloomberg', aliases: ['Bloomberg'] },
  { id: 'booking', name: 'Booking.com', aliases: ['Booking.com'] },
  { id: 'canva', name: 'Canva', aliases: ['Canva'] },
  { id: 'capital-one', name: 'Capital One', aliases: ['Capital One'] },
  { id: 'chime', name: 'Chime', aliases: ['Chime'] },
  { id: 'coinbase', name: 'Coinbase', aliases: ['Coinbase'] },
  { id: 'confluent', name: 'Confluent', aliases: ['Confluent'] },
  { id: 'coupang', name: 'Coupang', aliases: ['Coupang'] },
  { id: 'databricks', name: 'Databricks', aliases: ['Databricks'] },
  { id: 'datadog', name: 'Datadog', aliases: ['Datadog'] },
  { id: 'deliveroo', name: 'Deliveroo', aliases: ['Deliveroo'] },
  { id: 'doordash', name: 'DoorDash', aliases: ['Doordash'] },
  { id: 'dropbox', name: 'Dropbox', aliases: ['Dropbox'] },
  { id: 'ebay', name: 'eBay', aliases: ['eBay'] },
  { id: 'expedia', name: 'Expedia', aliases: ['Expedia'] },
  { id: 'flipkart', name: 'Flipkart', aliases: ['Flipkart'] },
  { id: 'google', name: 'Google', aliases: ['Google'] },
  { id: 'gusto', name: 'Gusto', aliases: ['Gusto'] },
  { id: 'headway', name: 'Headway', aliases: ['Headway'] },
  { id: 'hubspot', name: 'HubSpot', aliases: ['Hubspot'] },
  { id: 'instacart', name: 'Instacart', aliases: ['Instacart'] },
  { id: 'klaviyo', name: 'Klaviyo', aliases: ['Klaviyo'] },
  { id: 'lacework', name: 'Lacework', aliases: ['Lacework'] },
  { id: 'linkedin', name: 'LinkedIn', aliases: ['LinkedIn'] },
  { id: 'lyft', name: 'Lyft', aliases: ['Lyft'] },
  { id: 'meta', name: 'Meta (Facebook)', aliases: ['Facebook'] },
  { id: 'microsoft', name: 'Microsoft', aliases: ['Microsoft'] },
  { id: 'netflix', name: 'Netflix', aliases: ['Netflix'] },
  { id: 'notion', name: 'Notion', aliases: ['Notion'] },
  { id: 'nutanix', name: 'Nutanix', aliases: ['Nutanix'] },
  { id: 'oracle', name: 'Oracle (OCI)', aliases: ['OCI'] },
  { id: 'opendoor', name: 'Opendoor', aliases: ['OpenDoor'] },
  { id: 'patreon', name: 'Patreon', aliases: ['Patreon'] },
  { id: 'paypal', name: 'PayPal', aliases: ['Paypal'] },
  { id: 'paytm', name: 'Paytm', aliases: ['Paytm'] },
  { id: 'pinterest', name: 'Pinterest', aliases: ['Pinterest'] },
  { id: 'qualtrics', name: 'Qualtrics', aliases: ['Qualtrics'] },
  { id: 'reputation', name: 'Reputation', aliases: ['Reputation.com'] },
  { id: 'revolut', name: 'Revolut', aliases: ['Revolut'] },
  { id: 'roblox', name: 'Roblox', aliases: ['Roblox'] },
  { id: 'rubrik', name: 'Rubrik', aliases: ['Rubrik'] },
  { id: 'snap', name: 'Snap', aliases: ['Snap'] },
  { id: 'snowflake', name: 'Snowflake', aliases: ['Snowflake'] },
  { id: 'square', name: 'Square (Block)', aliases: ['Square'] },
  { id: 'stripe', name: 'Stripe', aliases: ['Stripe'] },
  { id: 'stubhub', name: 'StubHub', aliases: ['Stubhub'] },
  { id: 'swyftx', name: 'Swyftx', aliases: ['Swyftx'] },
  { id: 'tiktok', name: 'TikTok', aliases: ['TikTok'] },
  { id: 'trade-republic', name: 'Trade Republic', aliases: ['Trade Republic'] },
  { id: 'twitch', name: 'Twitch', aliases: ['Twitch'] },
  { id: 'twitter', name: 'X (Twitter)', aliases: ['Twitter'] },
  { id: 'uber', name: 'Uber', aliases: ['Uber'] },
  { id: 'vanta', name: 'Vanta', aliases: ['Vanta'] },
  { id: 'visa', name: 'Visa', aliases: ['Visa'] },
  { id: 'wealthfront', name: 'Wealthfront', aliases: ['Wealthfront'] },
  { id: 'wise', name: 'Wise', aliases: ['Wise'] },
];

/** Labels that are too vague to attribute. They are recorded as "unknown company". */
export const vagueLabels = ['Some FAANG'];

export function companyByAlias(label: string) {
  return companies.find((company) => company.aliases.includes(label));
}
