// const withPWA = require("next-pwa");
// const runtimeCaching = require("next-pwa/cache");

const fs = require("fs");
const path = require("path");
const {
    siteOrigin,
    previewWorldOrigin,
    looksSameSite,
} = require("./utils/siteOrigin");
const {
    GAME_BUILDS_DIR,
    GAME_BUILDS_PATH,
    gameNetworkHeaders,
} = require("./features/games/publish/networkPolicy");
const { PAGE_REDIRECTS } = require("./utils/reservedLinks");

// Firebase config is env-only (see env.ts). Fail production builds early
// rather than shipping a site that cannot sign anyone in.
const REQUIRED_FIREBASE_ENV = [
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_APP_ID",
    "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
];
const missingFirebaseEnv = REQUIRED_FIREBASE_ENV.filter(
    (name) => !process.env[name]
);
if (missingFirebaseEnv.length) {
    const message = `Missing Firebase settings: ${missingFirebaseEnv.join(
        ", "
    )}. Copy frontend/.env.example and fill in your own Firebase project.`;
    if (
        process.env.NODE_ENV === "production" &&
        process.env.ALLOW_MISSING_FIREBASE_ENV !== "1"
    )
        throw new Error(message);
    console.warn(message);
}

// Licensed fonts live outside the repo (docs/fonts.md). Only preload them
// when scripts/fetch-licensed-fonts.mjs put them in place.
const hasLicensedFonts = (() => {
    try {
        return fs
            .readdirSync(path.join(__dirname, "public/fonts/licensed"))
            .some((name) => /\.(otf|ttf|woff2?)$/i.test(name));
    } catch {
        return false;
    }
})();

let removeConsoleConf = {};

if (process.env.NODE_ENV === "production") {
    removeConsoleConf = {
        removeConsole: {
            exclude: ["error"],
        },
    };
}

/**
 * Files whose URL changes whenever their content does: cached for a year and
 * never revalidated. Only add a folder here if every file name in it carries
 * a content hash or sits in a version-named folder that is never rewritten.
 */
const STATIC_IMMUTABLE = [
    { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
];
const STATIC_IMMUTABLE_SOURCES = [
    // Lobby motion packs: name.<12 hex content hash>.lcp (the manifests that
    // point at them are not hashed and stay in the revalidated tier).
    "/lobby/:pack/:file([A-Za-z0-9_-]+\\.[0-9a-f]{12}\\.lcp)",
    // detect-gpu benchmark tables, one folder per library version.
    "/detect-gpu/:version(\\d+\\.\\d+\\.\\d+)/:file*",
];

/**
 * Engine and font files with fixed names (decoders, fonts, rooms, maps): used
 * from the browser cache for an hour, then served stale for up to a day while
 * the browser revalidates in the background. A changed file reaches every
 * visitor within that window. Version their paths to make them immutable.
 */
const STATIC_REVALIDATED = [
    {
        key: "Cache-Control",
        value: "public, max-age=3600, stale-while-revalidate=86400",
    },
];
const STATIC_REVALIDATED_SOURCES = [
    "/draco/:path*",
    "/basis/:path*",
    "/libs/basis/:path*",
    "/fonts/:path*",
    "/lobby/:path*",
    "/models/:path*",
    "/envmaps/:path*",
    "/textures/:path*",
];

// Branches whose previews show games before launch: games-dev, and game
// branches cut from it that need a playable preview before they merge
// there (gamesPreview.ts).
const GAMES_BRANCHES = [
    "games-dev",
    "claude/project-thread-3tvgr1",
    // Party Plaza; remove when the branch merges.
    "claude/vibrant-wozniak-dlm3hj",
    // Face Lab and live drafts; remove when the branch merges.
    "claude/loving-wozniak-rpwrgv",
    // The games-dev catch-up with main; remove when it merges.
    "claude/project-thread-e57q1r",
];

// Branches whose previews use the Paris arena instead of the fallback.
const ARENA_PREVIEW_BRANCHES = [
    ...GAMES_BRANCHES,
    "dev",
    "dev-commerce",
    // The multiplayer lag work; remove when the branch merges.
    "claude/project-thread-w2jhut",
];

/** @type {import('next').NextConfig} */
// The world host must be another site, not another name under this one.
const worldOrigin =
    process.env.NEXT_PUBLIC_WORLD_ORIGIN || previewWorldOrigin();
if (worldOrigin && looksSameSite(siteOrigin(), worldOrigin))
    console.warn(
        `[worlds] NEXT_PUBLIC_WORLD_ORIGIN (${worldOrigin}) looks like the same site as ${siteOrigin()}. ` +
            "Worlds are framed to keep them apart from the account: give the world host a domain of its own."
    );

const nextConfig = {
    outputFileTracingIncludes: { "/api/luna-park/*": ["./luna-park.bin"] },
    // Lets a dev server run beside a production build (NEXT_DIST_DIR=.next-dev).
    distDir: process.env.NEXT_DIST_DIR || ".next",
    poweredByHeader: false,
    env: {
        NEXT_PUBLIC_LICENSED_FONTS: hasLicensedFonts ? "1" : "",
        NEXT_PUBLIC_SITE_ORIGIN: siteOrigin(),
        // Which Vercel deployment this is, for the code that reads it
        // (dev frames and live drafts run on previews only), whether or not
        // the project exposes Vercel's own variables to the build.
        NEXT_PUBLIC_GAME_HEALTH_BUILD:
            process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || "",
        NEXT_PUBLIC_VERCEL_ENV:
            process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || "",
        // Set in the environment, these are as set. A preview of the trial
        // branch turns both on by itself (utils/siteOrigin.js).
        NEXT_PUBLIC_WORLD_ORIGIN: worldOrigin,
        // World scripts are on everywhere; "0" in the environment turns
        // them off (features/world-scripts/basics.ts flagOn).
        NEXT_PUBLIC_WORLD_SCRIPTS: process.env.NEXT_PUBLIC_WORLD_SCRIPTS || "1",
        // Every preview says its load stages in the console
        // (utils/loadTimings.ts); production never does unless asked.
        NEXT_PUBLIC_LOAD_STAGES:
            process.env.NEXT_PUBLIC_LOAD_STAGES ||
            (process.env.VERCEL_ENV === "preview" ? "1" : ""),
        // A games preview plays on the arena in Paris (Fly app
        // oncyber-arena), which runs this branch's multiplayer code (party
        // match channel, server physics, fast patches for small game
        // rooms) and holds the voice relay keys. Without this a preview
        // falls back to the old arena VM in Iowa.
        NEXT_PUBLIC_ARENA_URL:
            process.env.NEXT_PUBLIC_ARENA_URL ||
            (process.env.VERCEL_ENV === "preview" &&
            ARENA_PREVIEW_BRANCHES.includes(process.env.VERCEL_GIT_COMMIT_REF)
                ? "https://oncyber-arena.fly.dev"
                : ""),
        // Café Terrace leads the staff picks on previews; production
        // only once NEXT_PUBLIC_FEATURED_WORLDS=1 is set there.
        NEXT_PUBLIC_FEATURED_WORLDS:
            process.env.NEXT_PUBLIC_FEATURED_WORLDS ||
            (process.env.VERCEL_ENV === "preview" ? "1" : ""),
        // Games are launched: on everywhere. GAMES_PREVIEW=0 in the
        // environment hides them again (pages, builds, publishing).
        NEXT_PUBLIC_GAMES_PREVIEW: process.env.GAMES_PREVIEW === "0" ? "" : "1",
        NEXT_PUBLIC_AWE_PLAYER_ORIGIN:
            process.env.NEXT_PUBLIC_AWE_PLAYER_ORIGIN ||
            (process.env.VERCEL_ENV === "preview" &&
            process.env.VERCEL_GIT_COMMIT_REF ===
                "feat/embedded-world-readiness"
                ? "https://oo-git-feat-oncyber-guest-player-oncyber.vercel.app"
                : ""),
    },
    experimental: {
        // The lobby imports shared TS from ../multiplayer (protocol, identity,
        // crowd room). Without this, Next only compiles TS inside frontend/.
        externalDir: true,
    },
    // Generate browser source maps only when we're going to upload them to
    // PostHog (POSTHOG_CLI_API_KEY set in the production Vercel env). Keeps
    // preview/local builds fast, and is a no-op until that secret is added. The
    // postbuild step (scripts/posthog-sourcemaps.mjs) uploads them to PostHog
    // Error Tracking, then deletes the .map files so source isn't served publicly.
    productionBrowserSourceMaps: !!process.env.POSTHOG_CLI_API_KEY,
    typescript: {
        // !! WARN !!
        // Dangerously allow production builds to successfully complete even if
        // your project has type errors.
        // !! WARN !!
        ignoreBuildErrors: true,
    },
    compiler: {
        styledComponents: true,
        ...removeConsoleConf,
    },
    // pwa: {
    //     dest: "public",

    //     runtimeCaching,

    //     disable: process.env.NODE_ENV === "development",

    //     scope: "/",
    // },
    webpack: (config, { isServer, dev }) => {
        // utils/net/publicFetch is server-only; shared modules guard its use
        // with `typeof window`, so the browser bundle only needs stubs.
        if (!isServer) {
            config.resolve.fallback = {
                ...(config.resolve.fallback || {}),
                dns: false,
                net: false,
            };
        }
        config.experiments = { topLevelAwait: true, layers: true };

        // One Three for the whole app. `three`, `three/webgpu` and `three/tsl`
        // share build/three.core.js, so classes are identical across entries.
        // TS's classic resolver can't read package exports; pin the subpaths.
        const threeBuild = path.dirname(require.resolve("three/webgpu"));
        config.resolve.alias = {
            ...config.resolve.alias,
            "three/webgpu$": path.join(threeBuild, "three.webgpu.js"),
            "three/tsl$": path.join(threeBuild, "three.tsl.js"),
        };
        const rules = [
            // three r187 uses static class blocks, which the Terser bundled
            // with next 13.1 can't parse. Lowering them alone leaves a
            // `static #_` field that this Terser then mis-hoists (`this` is
            // lost), so lower class fields too, to plain assignments.
            {
                test: /\.js$/,
                include: fs.realpathSync(path.dirname(threeBuild)),
                use: {
                    loader: "babel-loader",
                    options: {
                        babelrc: false,
                        configFile: false,
                        compact: false,
                        plugins: [
                            "@babel/plugin-transform-class-static-block",
                            "@babel/plugin-transform-class-properties",
                            "@babel/plugin-transform-private-methods",
                        ],
                    },
                },
            },

            // Shaders

            {
                test: /\.worker\.js$/,
                use: { loader: "worker-loader" },
            },

            {
                test: /\.(glsl|frag|vert)$/,
                exclude: /node_modules/,
                loader: path.resolve("glslifyloader/glslifyimport.js"),
            },
            {
                test: /\.(glsl|frag|vert)$/,
                exclude: /node_modules/,
                loader: "raw-loader",
            },
            {
                test: /\.(glsl|frag|vert)$/,
                exclude: /node_modules/,
                loader: "glslify-loader",
            },
        ];

        for (const rule of rules) {
            config.module.rules.push(rule);
        }

        // Minify browser bundles with Terser, not the SWC minifier: SWC once
        // miscompiled control flow here (fetchExhibitData constant-folded its
        // `type` param and dropped the custom-link branch, 404ing galleries).
        if (!dev && !isServer) {
            const TerserPlugin = require("terser-webpack-plugin");
            config.optimization.minimizer = [
                new TerserPlugin({
                    parallel: true,
                    terserOptions: {
                        ecma: 2020,
                        compress: { passes: 1 },
                        format: { comments: false },
                    },
                    extractComments: false,
                }),
            ];
        }

        return config;
    },
    async headers() {
        const headers = [];

        if (process.env.NEXT_PUBLIC_VERCEL_ENV === "preview") {
            headers.push({
                headers: [
                    {
                        key: "X-Robots-Tag",
                        value: "noindex",
                    },
                ],
                source: "/:path*",
            });
        }

        // Where an AI agent starts, said on every page's answer, so a client
        // that reads only headers (or a HEAD request) finds it.
        for (const source of ["/", "/about", "/docs/:path*"])
            headers.push({
                source,
                headers: [
                    {
                        key: "Link",
                        value: '</llms.txt>; rel="alternate"; type="text/plain"',
                    },
                ],
            });

        // Internal tools and sign-in helpers stay out of search results.
        for (const source of [
            "/dev/:path*",
            "/design",
            "/cli-auth",
            "/_trpc",
        ]) {
            headers.push({
                source,
                headers: [{ key: "X-Robots-Tag", value: "noindex" }],
            });
        }

        headers.push({
            source: "/(.*)",
            headers: [
                // TODO: enable after new entry page release
                // {
                //     key: "X-Frame-Options",
                //     value: "SAMEORIGIN",
                // },
                {
                    key: "X-Content-Type-Options",
                    value: "nosniff",
                },
                {
                    key: "Referrer-Policy",
                    value: "strict-origin-when-cross-origin",
                },
                ...(process.env.NODE_ENV === "production"
                    ? [
                          {
                              key: "Strict-Transport-Security",
                              value: "max-age=31536000; includeSubDomains",
                          },
                      ]
                    : []),
            ],
        });

        // Pages that grant access or edit a space must never be framed by
        // another site (clickjacking). Spaces themselves stay embeddable.
        const NO_THIRD_PARTY_FRAMES = [
            {
                key: "Content-Security-Policy",
                value: "frame-ancestors 'self'",
            },
        ];
        for (const source of [
            "/cli-auth",
            "/studio",
            "/studio/:path*",
            "/create",
            "/create/:path*",
        ])
            headers.push({ source, headers: NO_THIRD_PARTY_FRAMES });

        // Games run in an opaque-origin sandboxed frame (features/games), so
        // the browser fetches their modules and files in CORS mode. They are
        // public static files with no credentials.
        headers.push({
            source: `${GAME_BUILDS_PATH}/:id/:path*`,
            headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
        });
        // A game reaches its own files and the hosts it declared, nothing
        // else (features/games/publish/networkPolicy.js, docs/games/trust.md).
        headers.push(
            ...gameNetworkHeaders(path.join(__dirname, GAME_BUILDS_DIR), fs)
        );

        // Browser caching for static files under public/ (Next already serves
        // /_next/static, where the engine and three.js chunks live, as
        // immutable). Without these, every file here is revalidated on each
        // use. Later entries win, so the immutable rules come last.
        for (const source of STATIC_REVALIDATED_SOURCES)
            headers.push({ source, headers: STATIC_REVALIDATED });
        for (const source of STATIC_IMMUTABLE_SOURCES)
            headers.push({ source, headers: STATIC_IMMUTABLE });

        // Games fetch these public avatars from opaque-origin frames.
        // Leave profile and upload routes under their own access policies.
        headers.push({
            source: "/models/regulars/:path*",
            headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
        });

        return headers;
    },
    async redirects() {
        return [
            {
                source: "/exhibits/:path*",
                destination: "/spaces/:path*",
                permanent: true,
            },
            {
                source: "/upload",
                destination: "/destinations",
                permanent: true,
            },
            {
                source: "/uploader",
                destination: "/destinations",
                permanent: true,
            },
            {
                source: "/create",
                destination: "/studio",
                permanent: true,
            },
            // The landing is the explore page now.
            {
                source: "/explore",
                destination: "/",
                permanent: true,
            },
            // So is the old "Live worlds" list: it shared the home page's
            // title, and its cards no longer loaded their covers or names.
            {
                source: "/discover",
                destination: "/",
                permanent: true,
            },
            // The old templates grid and feed still drew the previous site's
            // header and look. Create and the landing replace them. Not
            // permanent, so the old pages can come back.
            {
                source: "/templates",
                destination: "/?create=gallery",
                permanent: false,
            },
            {
                source: "/feed",
                destination: "/",
                permanent: false,
            },
            ...Object.entries(PAGE_REDIRECTS).map(([from, destination]) => ({
                source: `/${from}`,
                destination,
                permanent: true,
            })),
        ];
    },
    rewrites: async () => {
        const isVercelProdDeploy = process.env.VERCEL_ENV === "production";

        const posthogRewrites = [
            {
                source: "/ingest/static/:path*",
                destination: "https://us-assets.i.posthog.com/static/:path*",
            },
            {
                source: "/ingest/array/:path*",
                destination: "https://us-assets.i.posthog.com/array/:path*",
            },
            {
                source: "/ingest/:path*",
                destination: "https://us.i.posthog.com/:path*",
            },
        ];

        // The sitemap is built from the spaces (pages/api/sitemap).
        const sitemapRewrites = [
            { source: "/sitemap.xml", destination: "/api/sitemap" },
            {
                source: "/sitemaps/:name.xml",
                destination: "/api/sitemap/:name",
            },
        ];

        // A profile link (/@name) is the lobby with that person's panel
        // open: the address stays /@name, so it is the page search engines
        // index. `profileLink` tells the page the name came from a link, so
        // an unknown one answers 404 (utils/serverside/landingServerSideProps).
        const profileRewrites = [
            {
                // The parameter is named for the query key it fills, so the
                // page's query holds nothing else from the link.
                source: "/@:profile",
                destination: "/?lobby=1&profile=:profile&profileLink=1",
            },
        ];

        // Docs as plain text for agents (see features/docs/content.ts).
        const docsRewrites = [
            { source: "/llms.txt", destination: "/api/docs/llms" },
            { source: "/.well-known/llms.txt", destination: "/api/docs/llms" },
            {
                source: "/llms-full.txt",
                destination: "/api/docs/llms?full=1",
            },
            { source: "/docs.md", destination: "/api/docs/raw" },
            // The games SDK's guide for agents (games/llms.txt).
            {
                source: "/games/llms.txt",
                destination: "/api/docs/raw?slug=build-a-game",
            },
            {
                source: "/docs/:slug.md",
                destination: "/api/docs/raw?slug=:slug",
            },
        ];

        if (isVercelProdDeploy) {
            return {
                beforeFiles: [
                    {
                        source: "/:path*.map",
                        destination: "/404",
                    },
                ],
                //
                afterFiles: [
                    {
                        source: "/template",
                        destination: "/marketplace",
                    },
                    ...profileRewrites,
                    ...sitemapRewrites,
                    ...docsRewrites,
                    ...posthogRewrites,
                ],
            };
        }

        //
        return [
            {
                source: "/templates",
                destination: "/marketplace",
            },
            ...profileRewrites,
            ...sitemapRewrites,
            ...docsRewrites,
            ...posthogRewrites,
        ];
    },
    skipTrailingSlashRedirect: true,
    i18n: {
        locales: ["en", "ja"],
        defaultLocale: "en",
    },
};

/**
 * `pnpm -C frontend analyze` (ANALYSE=true; ANALYZE=true also works) writes
 * one static bundle report per compiler to `.next/analyze/`: client.html,
 * nodejs.html and edge.html. Regular builds never load the analyzer.
 */
function withBundleAnalyzer(config) {
    const enabled = [process.env.ANALYSE, process.env.ANALYZE].includes("true");
    if (!enabled) return config;
    // webpack-bundle-analyzer comes with @next/bundle-analyzer (a dev
    // dependency). That wrapper names every server report server.html, so
    // the edge compile (middleware.ts) would overwrite the Node one.
    const { BundleAnalyzerPlugin } = require(require.resolve(
        "webpack-bundle-analyzer",
        { paths: [path.dirname(require.resolve("@next/bundle-analyzer"))] }
    ));
    return {
        ...config,
        webpack(webpackConfig, options) {
            const name = options.isServer
                ? options.nextRuntime === "edge"
                    ? "edge"
                    : "nodejs"
                : "client";
            webpackConfig.plugins.push(
                new BundleAnalyzerPlugin({
                    analyzerMode: "static",
                    openAnalyzer: false,
                    // Relative to each compiler's output directory.
                    reportFilename: options.isServer
                        ? `../analyze/${name}.html`
                        : `./analyze/${name}.html`,
                })
            );
            return config.webpack(webpackConfig, options);
        },
    };
}

// module.exports = withPWA(nextConfig);
module.exports = withBundleAnalyzer(nextConfig);
