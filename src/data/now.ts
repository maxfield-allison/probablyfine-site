// Change this month when the /now entry changes.
export const nowUpdated = '2026-12';
export const nowDate = new Date(`${nowUpdated}-01T00:00:00Z`);

// The focus areas the /now page lists, also read by the terminal (`cat now`).
// No internal hostnames/IPs or client detail.
export const focus = [
  {
    id: "running-the-lab",
    label: "Running the lab",
    heading: "Keeping the lab useful",
    body: "I keep coming back to recovery. Restoring the configuration gets me partway there. I still need to open the application and see whether it works.",
    href: "/labs",
    action: "See the lab",
  },
  {
    id: "shipping-software",
    label: "Shipping software",
    heading: "Released tools to keep looking after",
    body: "Plate|Fold and Vacancyd are out. I’m paying attention to what it takes to install and use them outside my own setup.",
    href: "/software",
    action: "Browse the software",
  },
  {
    id: "writing-it-down",
    label: "Writing it down",
    heading: "Making room for the longer account",
    body: "I’ve been writing down some decisions from the lab. I’d like to write about the ginkgo and Japanese maples, too.",
    href: "/blog",
    action: "Read published pieces",
  },
  {
    id: "open-source",
    label: "Open source",
    heading: "Maintaining dnsweaver",
    body: "dnsweaver started with my own internal and external DNS, and other people's environments keep making it more useful to think about. I'm maintaining the product and its releases, directing agent implementation and reviews, and paying attention to the boundaries around ownership. Someone using Proxmox contributed source improvements that I now use in my own lab.",
    href: "/software#dnsweaver",
    action: "Read about dnsweaver",
  },
  {
    id: "upstream",
    label: "Upstream",
    heading: "Contributing to someone else's project",
    body: "I’ve contributed to Laya and continue to work on upstream projects. Agents implement changes under my direction; I choose the work, review submissions and handle the discussion. Laya belongs to its maintainer. I like the practical requirement to understand another project's structure and conventions before asking someone else to review what I'm sending.",
    href: "https://github.com/NandhaKishorM/laya",
    action: "Explore Laya",
  },
  {
    id: "sharpening-the-craft",
    label: "Sharpening the craft",
    heading: "Less reconstruction, more useful context",
    body: "I used to burn model time asking what had already happened. I’m moving the repeatable part into code so the agent can start with the evidence it needs.",
    href: "/ai",
    action: "How I use AI",
  },
];
