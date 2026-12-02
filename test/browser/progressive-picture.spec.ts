import { expect, test } from "@playwright/test";

for (const scenario of [
  { name: "desktop", width: 800 },
  { name: "mobile", width: 375 },
]) {
  test(`loads the active ${scenario.name} source in a real browser`, async ({
    page,
  }) => {
    const requestedImages: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "image") {
        requestedImages.push(request.url());
      }
    });
    await page.setViewportSize({ width: scenario.width, height: 600 });
    await page.goto("/test/browser/fixture.html");

    const picture = page.locator("picture");
    const img = picture.locator("img");
    await expect
      .poll(() =>
        img.evaluate((element) => String(Reflect.get(element, "currentSrc"))),
      )
      .toContain(`${scenario.name}-preview`);
    await expect(img).not.toHaveClass(/img-progressive/);
    await expect(img).toHaveAttribute("alt", "Progressively loaded test image");

    await picture.scrollIntoViewIfNeeded();

    await expect(img).toHaveClass(/img-progressive/);
    await expect(img).toHaveAttribute("alt", "High-resolution test image");
    await expect(img).not.toHaveAttribute("data-src");
    await expect
      .poll(() =>
        img.evaluate((element) => String(Reflect.get(element, "currentSrc"))),
      )
      .toContain(`${scenario.name}-full`);
    await expect(picture.locator("source").nth(0)).toHaveAttribute(
      "srcset",
      "/test/browser/pixel.svg?desktop-full",
    );
    await expect(picture.locator("source").nth(1)).toHaveAttribute(
      "srcset",
      "/test/browser/pixel.svg?mobile-full",
    );

    expect(
      requestedImages.some((url) => url.endsWith(`${scenario.name}-full`)),
    ).toBe(true);
    expect(
      requestedImages.some((url) =>
        url.endsWith(
          `${scenario.name === "desktop" ? "mobile" : "desktop"}-full`,
        ),
      ),
    ).toBe(false);
  });
}

for (const elementType of ["img", "picture"] as const) {
  test(`preserves request settings when preloading ${elementType}`, async ({
    page,
  }) => {
    const requests: { url: string; headers: Record<string, string> }[] = [];
    await page.route("http://images.test/**", async (route) => {
      const request = route.request();
      requests.push({ url: request.url(), headers: request.headers() });
      await route.fulfill({
        contentType: "image/svg+xml",
        headers: { "access-control-allow-origin": "*" },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
      });
    });
    await page.goto("/test/browser/fixture.html");

    await page.evaluate(async (type) => {
      const image = document.createElement("img");
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      image.src = "http://images.test/preview.svg";
      const element =
        type === "picture" ? document.createElement("picture") : image;
      if (element instanceof HTMLPictureElement) {
        const source = document.createElement("source");
        source.srcset = "http://images.test/preview.svg";
        source.dataset.src = "http://images.test/full.svg";
        element.append(source, image);
      } else {
        image.dataset.src = "http://images.test/full.svg";
      }
      document.body.append(element);
      await image.decode();
      const modulePath = "/dist/progressive-picture.js";
      const { forceLoad } = await import(modulePath);
      await forceLoad(element);
    }, elementType);

    const preload = requests.find((request) =>
      request.url.endsWith("/full.svg"),
    );
    expect(preload).toBeDefined();
    expect(preload?.headers.referer).toBeUndefined();
    expect(preload?.headers.origin).toBe("http://127.0.0.1:4173");
  });
}
