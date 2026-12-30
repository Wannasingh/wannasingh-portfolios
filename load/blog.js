// k6 load test (Jenkins "Load" stage) against the throwaway CI stack, never staging or prod.
// Reads only: feed pages, the carousel, one post, categories and health.
// Fails the build if more than 1% of requests fail or the p95 latency budgets are missed.
import http from "k6/http";
import { check, group, sleep } from "k6";

const BASE = __ENV.BASE_URL;
if (!BASE) throw new Error("set BASE_URL");

export const options = {
  scenarios: {
    readers: {
      executor: "ramping-vus",
      startVUs: 1,
      stages: [
        { duration: "20s", target: 20 },
        { duration: "60s", target: 20 },
        { duration: "10s", target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{name:feed}": ["p(95)<500"],
    "http_req_duration{name:post}": ["p(95)<500"],
    "http_req_duration{name:featured}": ["p(95)<400"],
    "http_req_duration{name:health}": ["p(95)<200"],
    checks: ["rate>0.99"],
  },
};

export function setup() {
  const feed = http.get(`${BASE}/api/v1/blog/posts?limit=12`).json();
  const slugs = (feed.items || []).map((p) => p.slug);
  if (slugs.length === 0) throw new Error("the CI stack has no published posts to read");
  return { slugs };
}

export default function (data) {
  group("reader", () => {
    const feed = http.get(`${BASE}/api/v1/blog/posts?limit=12`, { tags: { name: "feed" } });
    check(feed, { "feed 200": (r) => r.status === 200 });
    const next = feed.status === 200 ? feed.json("next_cursor") : null;
    if (next) {
      const page = http.get(`${BASE}/api/v1/blog/posts?limit=12&cursor=${encodeURIComponent(next)}`, {
        tags: { name: "feed" },
      });
      check(page, { "next page 200": (r) => r.status === 200 });
    }
    check(http.get(`${BASE}/api/v1/blog/featured`, { tags: { name: "featured" } }), {
      "featured 200": (r) => r.status === 200,
    });
    const slug = data.slugs[Math.floor(Math.random() * data.slugs.length)];
    check(http.get(`${BASE}/api/v1/blog/posts/${slug}`, { tags: { name: "post" } }), {
      "post 200": (r) => r.status === 200,
    });
    check(http.get(`${BASE}/api/v1/blog/categories`, { tags: { name: "categories" } }), {
      "categories 200": (r) => r.status === 200,
    });
    check(http.get(`${BASE}/api/v1/health`, { tags: { name: "health" } }), {
      "health 200": (r) => r.status === 200,
    });
  });
  sleep(1);
}
