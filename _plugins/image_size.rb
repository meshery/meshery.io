require "fastimage"

# Liquid filter that returns the width and height attributes of a local image,
# read from the image file at build time:
#
#   <img src="{{ image | relative_url }}" {{ image | image_size_attributes }}>
#
# Browsers use the attributes to reserve space before the image has loaded, so
# the text below it does not jump. Returns an empty string when the size is not
# known (external URL, missing file, or a format without a size).
module ImageSizeFilter
  def image_size_attributes(image)
    source = @context.registers[:site].source
    file = File.join(source, image.to_s.strip)
    return "" unless File.file?(file)

    width, height = File.open(file, "rb") { |io| FastImage.size(io) }
    width && height ? %(width="#{width}" height="#{height}") : ""
  end
end

Liquid::Template.register_filter(ImageSizeFilter)
