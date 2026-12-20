import fs from "node:fs";

import { HtmlBasePlugin } from "@11ty/eleventy";
import htmlMinifierTerser from "html-minifier-terser";
import { transform } from "lightningcss";
import implicitFigures from "markdown-it-image-figures";
import { createHighlighter } from "shiki";

export default async function (eleventyConfig) {
	eleventyConfig.ignores.add("**/_**/*");

	// TODO: refactor
	eleventyConfig.addWatchTarget("src/styles/");
	eleventyConfig.on("eleventy.before", () => {
		const { code } = transform({
			code: fs.readFileSync("src/styles/index.css"),
			minify: true,
			sourceMap: true,
		});
		fs.mkdirSync("out/css", { recursive: true });
		fs.writeFileSync("out/css/index.css", code);
	});

	eleventyConfig.addPassthroughCopy("src/pages/favicon.png");
	eleventyConfig.addPassthroughCopy("src/pages/apple-touch-icon.png");

	eleventyConfig.addPlugin(HtmlBasePlugin);

	eleventyConfig.addGlobalData("site", {
		name: "penguin.show",
		url: "https://penguin.show",
	});

	eleventyConfig.addFilter("isoDateFilter", (value) => {
		const dateObj = new Date(value);
		const year = dateObj.getFullYear();
		const month = String(dateObj.getMonth() + 1).padStart(2, "0");
		const day = String(dateObj.getDate()).padStart(2, "0");
		return `${year}-${month}-${day}`;
	});

	eleventyConfig.addFilter("dateFilter", (value) => {
		const dateObj = new Date(value);
		const year = dateObj.getFullYear();
		const month = String(dateObj.getMonth() + 1).padStart(2, "0");
		const day = String(dateObj.getDate()).padStart(2, "0");
		return `${year}/${month}/${day}`;
	});

	eleventyConfig.addFilter("rfc3339DateFilter", (value) => {
		const date = new Date(value).toISOString().slice(0, 10);
		return `${date}T00:00:00+09:00`;
	});

	eleventyConfig.addCollection("article", (collectionApi) => {
		return collectionApi
			.getAll()
			.filter((item) => item.data.category === "article")
			.sort((a, b) => b.data.date - a.data.date);
	});

	eleventyConfig.addTransform("htmlPostProcess", function (content) {
		if ((this.page.outputPath || "").endsWith(".html")) {
			return htmlMinifierTerser.minify(content, {
				removeComments: true,
				collapseWhitespace: true,
			});
		}
		return content;
	});

	// ref: https://www.hoeser.dev/blog/2023-02-07-eleventy-shiki-simple/
	eleventyConfig.amendLibrary("md", () => {});
	eleventyConfig.on("eleventy.before", async () => {
		// TODO: cache
		const highlighter = await createHighlighter({
			themes: ["one-dark-pro"],
			langs: ["js", "ts", "css"],
		});
		eleventyConfig.amendLibrary("md", (mdLib) => {
			mdLib.set({
				highlight: (code, lang) =>
					highlighter.codeToHtml(code, {
						themes: {
							light: "one-dark-pro",
							dark: "one-dark-pro",
						},
						lang,
					}),
			});
			mdLib.use(implicitFigures);
		});
	});

	return {
		templateFormats: ["md", "njk", "css"],
		htmlTemplateEngine: "njk",
		dir: {
			input: "./src/pages/",
			output: "./out",
			includes: "../components",
			layouts: "../layouts",
		},
	};
}
