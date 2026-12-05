import { data } from "@/lib/data";
import { canonicalSamplesJson } from "@/lib/canonical";

export const dynamic = "force-dynamic";

/** Exact bytes whose sha256 is the resolution hash: `curl -s <url> | sha256sum`. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const samples = await data.getResolutionSamples(decodeURIComponent(id));
  if (!samples) return new Response("not resolved or unknown market\n", { status: 404 });
  return new Response(canonicalSamplesJson(samples), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `inline; filename="${id}.samples.json"`,
      "cache-control": "public, max-age=3600",
    },
  });
}
