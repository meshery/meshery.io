require "cgi"

# Populates Jekyll SEO title and description metadata on catalog design pages
# from their frontmatter fields (name and URI-encoded patternInfo).
#
# The generated frontmatter also sets `image` to an SVG, which jekyll-seo-tag
# publishes as og:image and twitter:image. Social networks do not show SVG
# images in link previews, so a PNG is used instead.
module CatalogPageMetadata
  EMPTY_PLACEHOLDERS = ['""', "''"].freeze
  SOCIAL_IMAGE = "/assets/images/logos/meshery-gradient.png"

  module_function

  def extract_description(raw_info)
    raw = raw_info.to_s.strip
    return nil if raw.empty?

    decoded = CGI.unescape(raw)
    decoded = decoded.valid_encoding? ? decoded.strip : decoded.scrub.strip
    return nil if decoded.empty? || EMPTY_PLACEHOLDERS.include?(decoded)

    decoded
  end

  def apply(document)
    return unless document.collection&.label == "catalog"

    document.data["title"] = document.data["name"] unless document.data["name"].to_s.empty?
    document.data["image"] = SOCIAL_IMAGE if document.data["image"].to_s.downcase.end_with?(".svg")

    return unless document.data["description"].to_s.strip.empty?

    description = extract_description(document.data["patternInfo"])
    document.data["description"] = description if description
  end
end

if defined?(Jekyll::Hooks)
  Jekyll::Hooks.register :documents, :pre_render do |document|
    CatalogPageMetadata.apply(document)
  end
end
