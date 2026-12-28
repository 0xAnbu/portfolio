import Portfolio from "@/components/portfolio";

export const dynamic = "force-dynamic";

export default function Home() {
  const contactEnabled = Boolean(process.env.RESEND_API_KEY?.trim() && process.env.CONTACT_FROM?.trim() && process.env.CONTACT_TO?.trim());
  return <Portfolio contactEnabled={contactEnabled} />;
}
