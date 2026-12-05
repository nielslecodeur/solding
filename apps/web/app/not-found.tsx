import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-bold">Market not found</h1>
      <p className="mt-2 text-zinc-500">It may have been mistyped, or not listed yet.</p>
      <Link href="/" className="mt-6 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
        Back to markets
      </Link>
    </div>
  );
}
