# Playwright runner: browsers come preinstalled in the image, pinned to the same version
# as @playwright/test. Build context: e2e/. Runs as the image's non-root pwuser.
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199
WORKDIR /e2e
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY --chown=pwuser:pwuser . .
# Playwright empties outputDir by removing and recreating it, which needs write access to
# /e2e itself (WORKDIR creates it as root).
RUN mkdir -p results && chown pwuser:pwuser /e2e results
USER pwuser
ENV CI=1
CMD ["npx", "playwright", "test", "--config", "playwright.config.ts"]
