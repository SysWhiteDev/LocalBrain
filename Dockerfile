# This dockerfile is very bloated, should be optimized
FROM oven/bun:1 AS base
WORKDIR /usr/src/app
RUN apt-get update -y && apt-get install -y openssl wget build-essential make git cmake ffmpeg

FROM base AS install
RUN mkdir -p /temp/dev
COPY package.json bun.lock /temp/dev/
RUN cd /temp/dev && bun install --frozen-lockfile

RUN mkdir -p /temp/prod
COPY package.json bun.lock /temp/prod/
RUN cd /temp/prod && bun install --frozen-lockfile

FROM base AS prerelease
COPY --from=install /temp/dev/node_modules node_modules
COPY . .

ENV NODE_ENV=production
# RUN bun test
# RUN bun run build

FROM base AS release
COPY --from=install /temp/prod/node_modules node_modules
COPY --from=prerelease /usr/src/app/tmp ./tmp
RUN chown -R bun:bun node_modules
RUN mkdir /usr/src/app/generated
RUN chown -R bun:bun /usr/src/app/generated
RUN chown -R bun:bun /usr/src/app/tmp
COPY --from=prerelease /usr/src/app/index.ts .
COPY --from=prerelease /usr/src/app/src ./src
COPY --from=prerelease /usr/src/app/package.json .

# PRISMA
COPY --from=prerelease /usr/src/app/prisma ./prisma
# Ensure a writable directory for the SQLite database and set ownership to the app user
RUN mkdir -p /lb_data && chown -R bun:bun /lb_data || true

USER bun
CMD ["sh", "-c", "bun run db && bun run start"]