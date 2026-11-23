import { ImageResponse } from "next/og";
import { site } from "@/lib/site";

export const dynamic = "force-static";

export const alt = site.title;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "#f7f8f7",
          color: "#191c1b",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: -120,
            right: -80,
            width: 420,
            height: 420,
            borderRadius: 420,
            background: "#e4eee8",
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "64px 72px",
            width: "100%",
            height: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                border: "1px solid #d7ded9",
                background: "#ffffff",
                display: "flex",
                justifyContent: "flex-end",
                padding: 8,
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 8,
                  background: "#1b624a",
                }}
              />
            </div>
            <div style={{ fontSize: 28, letterSpacing: -0.4 }}>
              {site.name}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div
              style={{
                fontSize: 18,
                letterSpacing: 4,
                color: "#1b624a",
                textTransform: "uppercase",
              }}
            >
              Enterprise pilot
            </div>
            <div
              style={{
                fontSize: 58,
                lineHeight: 1.05,
                letterSpacing: -1.6,
                maxWidth: 920,
              }}
            >
              Dedicated Mac mini for development teams.
            </div>
            <div
              style={{
                fontSize: 24,
                color: "#525b56",
                maxWidth: 760,
                lineHeight: 1.4,
              }}
            >
              Apple silicon for macOS development agents, builds and tests.
            </div>
          </div>

          <div
            style={{
              display: "flex",
              gap: 28,
              fontSize: 18,
              color: "#525b56",
            }}
          >
            <span>Apple Silicon</span>
            <span>Bare metal</span>
            <span>US and Korea pilot plans</span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
