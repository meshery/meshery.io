require "fastimage"

# Liquid filter that returns the width and height attributes of a local image,
# read from the image file at build time:
#
#   <img src="{{ image | relative_url }}" {{ image | image_size_attributes }}>
#
# Browsers use the attributes to reserve space before the image has loaded, so
# the text below it does not jump. Returns an empty string when the size is not
# known: an external URL, a format without a size, or a missing file. A missing
# file also logs a build warning, because the path is most likely a mistake.
module ImageSizeFilter
  EXTERNAL_URL = %r{\A(?:[a-z][a-z0-9+.-]*:|//)}i

  def image_size_attributes(image)
    path = image.to_s.strip
    return "" if path.empty? || path.match?(EXTERNAL_URL)

    file = File.join(@context.registers[:site].source, path)
    unless File.file?(file)
      Jekyll.logger.warn "Image size:", "#{path} is not a file, so no space is reserved for it. " \
                                        "Use the path as it is on disk, without URL encoding."
      return ""
    end

    width, height = File.open(file, "rb") { |io| FastImage.size(io) }
    width && height ? %(width="#{width}" height="#{height}") : ""
  end
end

Liquid::Template.register_filter(ImageSizeFilter)
