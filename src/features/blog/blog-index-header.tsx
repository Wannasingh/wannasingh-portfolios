import { PageHeader } from "@/components/layout/page";

/** Static opening of /blog; also rendered by app/blog/loading.tsx so it never flickers. */
export function BlogIndexHeader() {
  return (
    <PageHeader
      label="Blog"
      title="Notes from the data layer"
      subtitle="Things I learn while building products and keeping their databases alive — schema design, Galera, Rust, and the infrastructure in between."
    />
  );
}
