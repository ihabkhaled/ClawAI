# Web research reads end tags like a browser, and Brave searches the right country

- A web page that closes a script or a paragraph with a space or an attribute, such as `</script >`, is
  now read the way a browser reads it. Before, the script's code could leak into the text the research
  read from the page.
- The keyless search fallbacks (DuckDuckGo and Bing) and a few address clean-up steps could be slowed
  down for seconds or minutes by an unusual answer. They now take time in step with the answer's size.
  Normal results are exactly the same.
- When a search is about a country, Brave now searches from that country too (if Brave serves it), as
  Google already did. Other searches keep the United States.
