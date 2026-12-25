"""Everything you are likely to change: words, places, times, address. Then run ./make.sh"""
import os

ADDRESS = ""                       # shown on the last card; leave empty until the domain is final
PATHWAY, YEAR = "ssp245", 2070     # the 2.7°C world
WORLD = "2.7°C world"
API = os.environ.get("API", "http://127.0.0.1:8791/api/place")
WORK = os.path.expanduser(os.environ.get("WORK", "~/.cache/how-cooked-launch"))
OUT = os.path.expanduser(os.environ.get("OUT", "~/Videos/how-cooked-launch"))
FPS = 30

# name, lat, lon of the place (for our numbers), centre and zoom of the photo
PLACES = {
    "San Francisco":    dict(at=(37.775, -122.419), look=(37.665, -122.255), z=12),
    "Seville":          dict(at=(37.389, -5.984), look=(37.400, -5.950), z=12),
    "Phoenix":          dict(at=(33.448, -112.074), look=(33.445, -112.050), z=12),
    "Athens":           dict(at=(37.984, 23.728), look=(38.045, 23.800), z=12),
    "Dubai":            dict(at=(25.205, 55.270), look=(25.130, 55.150), z=13),
    "New York":         dict(at=(40.713, -74.006), look=(40.668, -73.965), z=13),
    "Barcelona":        dict(at=(41.387, 2.170), look=(41.400, 2.130), z=12),
    "Istanbul":         dict(at=(41.010, 28.960), look=(41.060, 29.020), z=12),
    "Venice":           dict(at=(45.438, 12.336), look=(45.435, 12.335), z=13),
    "Ho Chi Minh City": dict(at=(10.776, 106.701), look=(10.760, 106.720), z=12),
}

# The film. Times in seconds. The sound hits every cut by itself.
# series: the field of our API the number comes from (all of them are listed in numbers.json).
# paint: what is drawn on the photo. Keep it to what the number says:
#   comes = land the sea reaches at today's 1-in-100-year flood height, reach = the same with the sea rise of the year added,
#   heat = towns getting hotter, night = the same towns at night, dry = farmland drying out
# name = how long the place name stands alone, run = when the years start and stop moving (seconds into the shot)
FLOOD = ("a once-in-a-century flood,", "every {n} years", True)
DAYS40 = ("a year above 40°C (104°F)", "{n} days", False)
SHOTS = [
    dict(t=0.0, place="San Francisco", paint="comes", series="floodYears", text=FLOOD, name=0.8, run=(1.35, 2.3)),
    dict(t=3.5, place="Phoenix", paint="heat", series="hd40", text=DAYS40, name=0.5, run=(0.85, 1.5)),
    dict(t=5.75, place="Istanbul", paint="night", series="tr", text=("a year that stay above 20°C (68°F)", "{n} nights", False), name=0.5, run=(0.85, 1.5)),
    dict(t=8.0, place="Ho Chi Minh City", paint="reach", series="floodKm", text=("in reach of a severe sea flood", "{n} km²", False), name=0.5, run=(0.8, 1.4)),
]
# Then one number per city, already in YEAR, a little faster each time. `len` is the length in seconds.
QUICK_AT = 10.0
QUICK = [
    dict(place="Athens", paint="heat", series="hd35", text=("a year above 35°C (95°F)", "{n} days", False), len=.75),
    dict(place="New York", paint="reach", series="floodKm", text=("in reach of a severe sea flood", "{n} km²", False), len=.7),
    dict(place="Seville", paint="dry", series="cdd", text=("in a row without real rain", "{n} days", False), len=.62),
    dict(place="Barcelona", paint="night", series="tr", text=("a year that stay above 20°C (68°F)", "{n} nights", False), len=.55),
    dict(place="Venice", paint="comes", series="floodYears", text=FLOOD, len=.48),
    dict(place="Dubai", paint="heat", series="hd40", text=DAYS40, len=.4),
]
GLOBE_AT, GLOBE_LAYER, GLOBE_YEARS, GLOBE_SMALL = 13.5, "heat", (2026, 2090), "heat danger on land"
BLACK_AT = 15.5
QUESTION = [(15.8, "How cooked "), (16.2, "is your "), (16.6, "place?")]  # builds up on one line
LOGO_AT, LOGO, TAGLINE = 17.9, "How Cooked?", "Type any place. See every year to 2100."
END = 20.0
CREDITS = ["Estimates from climate models for a 2.7°C world (SSP2-4.5), not forecasts. Flooded land is counted within 10 km of the centre, without sea walls.",
           "Photos: EOxCloudless 2016 by EOX, contains modified Copernicus Sentinel data, CC BY 4.0. Data: World Bank CCKP, NASA, IPCC AR6, Kirezci et al.",
           "Terrain: Mapzen/AWS. Towns, farmland and water: © OpenStreetMap contributors, OpenFreeMap."]
