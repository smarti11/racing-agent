// WestWynd Golf Course — derived from public/data/card.json
export const WW_COURSES = {
  "westwynd": {
    "id": "westwynd",
    "name": "WestWynd",
    "fullName": "WestWynd Golf Course",
    "club": "WestWynd Golf Course",
    "par": 71,
    "holes": [
      {
        "hole": 1,
        "par": 5,
        "hcpMen": 7,
        "hcpWomen": 7,
        "yards": {
          "blue": 574,
          "white": 540,
          "green": 514,
          "black": 454
        }
      },
      {
        "hole": 2,
        "par": 3,
        "hcpMen": 17,
        "hcpWomen": 17,
        "yards": {
          "blue": 177,
          "white": 151,
          "green": 142,
          "black": 109
        }
      },
      {
        "hole": 3,
        "par": 4,
        "hcpMen": 5,
        "hcpWomen": 5,
        "yards": {
          "blue": 450,
          "white": 390,
          "green": 349,
          "black": 289
        }
      },
      {
        "hole": 4,
        "par": 3,
        "hcpMen": 11,
        "hcpWomen": 11,
        "yards": {
          "blue": 172,
          "white": 163,
          "green": 134,
          "black": 70
        }
      },
      {
        "hole": 5,
        "par": 5,
        "hcpMen": 3,
        "hcpWomen": 3,
        "yards": {
          "blue": 603,
          "white": 590,
          "green": 540,
          "black": 525
        }
      },
      {
        "hole": 6,
        "par": 3,
        "hcpMen": 13,
        "hcpWomen": 13,
        "yards": {
          "blue": 182,
          "white": 162,
          "green": 125,
          "black": 111
        }
      },
      {
        "hole": 7,
        "par": 4,
        "hcpMen": 15,
        "hcpWomen": 15,
        "yards": {
          "blue": 402,
          "white": 385,
          "green": 350,
          "black": 242
        }
      },
      {
        "hole": 8,
        "par": 5,
        "hcpMen": 1,
        "hcpWomen": 1,
        "yards": {
          "blue": 608,
          "white": 498,
          "green": 461,
          "black": 400
        }
      },
      {
        "hole": 9,
        "par": 4,
        "hcpMen": 9,
        "hcpWomen": 9,
        "yards": {
          "blue": 440,
          "white": 404,
          "green": 364,
          "black": 352
        }
      },
      {
        "hole": 10,
        "par": 4,
        "hcpMen": 14,
        "hcpWomen": 14,
        "yards": {
          "blue": 358,
          "white": 351,
          "green": 307,
          "black": 269
        }
      },
      {
        "hole": 11,
        "par": 3,
        "hcpMen": 10,
        "hcpWomen": 10,
        "yards": {
          "blue": 201,
          "white": 184,
          "green": 151,
          "black": 141
        }
      },
      {
        "hole": 12,
        "par": 5,
        "hcpMen": 4,
        "hcpWomen": 4,
        "yards": {
          "blue": 470,
          "white": 462,
          "green": 453,
          "black": 406
        }
      },
      {
        "hole": 13,
        "par": 4,
        "hcpMen": 8,
        "hcpWomen": 8,
        "yards": {
          "blue": 334,
          "white": 318,
          "green": 251,
          "black": 240
        }
      },
      {
        "hole": 14,
        "par": 3,
        "hcpMen": 18,
        "hcpWomen": 18,
        "yards": {
          "blue": 170,
          "white": 148,
          "green": 117,
          "black": 109
        }
      },
      {
        "hole": 15,
        "par": 4,
        "hcpMen": 12,
        "hcpWomen": 12,
        "yards": {
          "blue": 395,
          "white": 364,
          "green": 354,
          "black": 308
        }
      },
      {
        "hole": 16,
        "par": 4,
        "hcpMen": 6,
        "hcpWomen": 6,
        "yards": {
          "blue": 400,
          "white": 367,
          "green": 340,
          "black": 296
        }
      },
      {
        "hole": 17,
        "par": 4,
        "hcpMen": 16,
        "hcpWomen": 16,
        "yards": {
          "blue": 375,
          "white": 355,
          "green": 345,
          "black": 241
        }
      },
      {
        "hole": 18,
        "par": 4,
        "hcpMen": 2,
        "hcpWomen": 2,
        "yards": {
          "blue": 442,
          "white": 415,
          "green": 390,
          "black": 237
        }
      }
    ]
  }
};

export const WW_TEES = [
  {
    "id": "blue",
    "name": "Blue"
  },
  {
    "id": "white",
    "name": "White / Atate"
  },
  {
    "id": "green",
    "name": "Green"
  },
  {
    "id": "black",
    "name": "Black"
  }
];

export const FORMATS = [
  { id: "scramble", name: "4-Person Scramble", teamBased: true, description: "One team score per hole; ranked by to-par with USGA scorecard playoff." },
  { id: "bestball", name: "Best Ball (Gross)", teamBased: false, useNet: false, description: "Each player records a score; team counts the lowest gross ball on each hole." },
  { id: "bestball_net", name: "Best Ball (Net)", teamBased: false, useNet: true, description: "Each player records a score; team counts the lowest net ball using WestWynd hole handicaps." },
  { id: "stroke", name: "Individual Stroke Play", teamBased: false, useNet: true, individual: true, description: "Individual gross & net leaderboard across the flight." },
  { id: "stableford", name: "Stableford Points", teamBased: false, useNet: true, points: true, description: "Modified Stableford points (Albatross 5, Eagle 4, Birdie 3, Par 2, Bogey 1, Double+ 0)." }
];

export const DEFAULT_WWGC_SPONSORS = [
  {
    "hole": 1,
    "name": "Adams Road Partners",
    "tagline": "Title Sponsor \u00b7 WestWynd Outing",
    "url": "https://www.westwyndgolf.com/",
    "accent": "#c4a04a",
    "contest": ""
  },
  {
    "hole": 2,
    "name": "WestWynd Grille",
    "tagline": "Hospitality & Beverage Cart",
    "url": "https://www.westwyndgolf.com/westwynd-grille",
    "accent": "#2f8f5b",
    "contest": ""
  },
  {
    "hole": 3,
    "name": "Oakland Township Community",
    "tagline": "Closest to the Pin \u00b7 Par 3",
    "url": "",
    "accent": "#c4a04a",
    "contest": "Closest to the Pin"
  },
  {
    "hole": 4,
    "name": "Rochester Hills Business Alliance",
    "tagline": "Local Partner",
    "url": "",
    "accent": "#4a8cc7",
    "contest": ""
  },
  {
    "hole": 5,
    "name": "Metro North Builders",
    "tagline": "Longest Drive (Men) \u00b7 Par 5",
    "url": "",
    "accent": "#6d8f72",
    "contest": "Longest Drive (Men)"
  },
  {
    "hole": 6,
    "name": "Precision Auto Group",
    "tagline": "Closest to the Pin \u00b7 Par 3",
    "url": "",
    "accent": "#c4a04a",
    "contest": "Closest to the Pin"
  },
  {
    "hole": 7,
    "name": "Great Lakes Wealth",
    "tagline": "Hole 7 Tee Sponsor",
    "url": "",
    "accent": "#3a7ca5",
    "contest": ""
  },
  {
    "hole": 8,
    "name": "Wyndgate Member Hosts",
    "tagline": "Sister-Club Welcome",
    "url": "https://www.westwyndgolf.com/",
    "accent": "#8c6d23",
    "contest": ""
  },
  {
    "hole": 9,
    "name": "Turn House Grill",
    "tagline": "Complimentary Turn Refreshments",
    "url": "",
    "accent": "#d97736",
    "contest": ""
  },
  {
    "hole": 10,
    "name": "Back Nine Presenting",
    "tagline": "Opening the Back 9 at WestWynd",
    "url": "",
    "accent": "#c4a04a",
    "contest": ""
  },
  {
    "hole": 11,
    "name": "Oakland County Health",
    "tagline": "Closest to the Pin \u00b7 Par 3",
    "url": "",
    "accent": "#2f8f5b",
    "contest": "Closest to the Pin"
  },
  {
    "hole": 12,
    "name": "Lakeside Manufacturing",
    "tagline": "Michigan Manufacturing Partner",
    "url": "",
    "accent": "#7b8a99",
    "contest": ""
  },
  {
    "hole": 13,
    "name": "Community Scholarship Fund",
    "tagline": "Supporting Local Youth Golf",
    "url": "",
    "accent": "#c4a04a",
    "contest": ""
  },
  {
    "hole": 14,
    "name": "North Oakland Realtors",
    "tagline": "Closest to the Pin \u00b7 Par 3",
    "url": "",
    "accent": "#b56576",
    "contest": "Closest to the Pin"
  },
  {
    "hole": 15,
    "name": "Great Lakes Automotive",
    "tagline": "Longest Drive (Women)",
    "url": "",
    "accent": "#4a8cc7",
    "contest": "Longest Drive (Women)"
  },
  {
    "hole": 16,
    "name": "WestWynd Banquets",
    "tagline": "Events & Patio Partner",
    "url": "https://www.westwyndgolf.com/",
    "accent": "#c4a04a",
    "contest": ""
  },
  {
    "hole": 17,
    "name": "Adams Corridor Merchants",
    "tagline": "Hole 17 Tee Sponsor",
    "url": "",
    "accent": "#8c6d23",
    "contest": ""
  },
  {
    "hole": 18,
    "name": "Closing Hole \u00b7 Awards & Dinner",
    "tagline": "Longest Putt Made \u00b7 18th Green",
    "url": "",
    "accent": "#c4a04a",
    "contest": "Longest Putt"
  }
];

export const DEFAULT_WWGC_AUCTION = [
  {
    "code": "01",
    "title": "Foursome at WestWynd",
    "donor": "WestWynd Golf Course",
    "value": "$420",
    "note": "Includes carts \u00b7 valid weekdays"
  },
  {
    "code": "02",
    "title": "Grille Dinner for 4",
    "donor": "WestWynd Grille",
    "value": "$180",
    "note": "Food credit \u00b7 beverages extra"
  },
  {
    "code": "03",
    "title": "Banquet Patio Credit",
    "donor": "WestWynd Events",
    "value": "$250",
    "note": "Toward a private patio booking"
  },
  {
    "code": "04",
    "title": "Lesson Package (3)",
    "donor": "WestWynd Golf Shop",
    "value": "$225",
    "note": "With staff teaching pro"
  },
  {
    "code": "05",
    "title": "Range Pass Bundle",
    "donor": "WestWynd Practice",
    "value": "$120",
    "note": "10 large buckets"
  },
  {
    "code": "06",
    "title": "WestWynd Stand Bag",
    "donor": "WestWynd Golf Shop",
    "value": "$240",
    "note": "Club logo embroidery"
  }
];

export const DEFAULT_WWGC_GROUPS = [
  {
    "name": "Adams Road Aces",
    "flight": "Gold Flight",
    "startHole": 1,
    "cart": "Cart 1",
    "players": [
      {
        "name": "Alex Morgan",
        "hcp": 8
      },
      {
        "name": "Jordan Reed",
        "hcp": 12
      },
      {
        "name": "Sam Patel",
        "hcp": 14
      },
      {
        "name": "Casey Brooks",
        "hcp": 18
      }
    ]
  },
  {
    "name": "Wetland Warriors",
    "flight": "Gold Flight",
    "startHole": 1,
    "cart": "Cart 2",
    "players": [
      {
        "name": "Taylor Quinn",
        "hcp": 6
      },
      {
        "name": "Devon Ellis",
        "hcp": 11
      },
      {
        "name": "Chris Hale",
        "hcp": 15
      },
      {
        "name": "Jamie Cole",
        "hcp": 20
      }
    ]
  },
  {
    "name": "Pavers & Pars",
    "flight": "Gold Flight",
    "startHole": 2,
    "cart": "Cart 3",
    "players": [
      {
        "name": "Drew Bennett",
        "hcp": 9
      },
      {
        "name": "Pat Keller",
        "hcp": 13
      },
      {
        "name": "Riley Shaw",
        "hcp": 16
      },
      {
        "name": "Morgan Lee",
        "hcp": 19
      }
    ]
  },
  {
    "name": "Oakland Classic",
    "flight": "Green Flight",
    "startHole": 3,
    "cart": "Cart 4",
    "players": [
      {
        "name": "Nick Grant",
        "hcp": 10
      },
      {
        "name": "Dana Ross",
        "hcp": 14
      },
      {
        "name": "Jesse Park",
        "hcp": 17
      },
      {
        "name": "Kelly Stone",
        "hcp": 22
      }
    ]
  },
  {
    "name": "Grille Regulars",
    "flight": "Green Flight",
    "startHole": 4,
    "cart": "Cart 5",
    "players": [
      {
        "name": "Greg Kampe",
        "hcp": 12
      },
      {
        "name": "Mike Vance",
        "hcp": 15
      },
      {
        "name": "Tom Abbott",
        "hcp": 16
      },
      {
        "name": "Steve Clark",
        "hcp": 18
      }
    ]
  },
  {
    "name": "Rochester Links",
    "flight": "Green Flight",
    "startHole": 5,
    "cart": "Cart 6",
    "players": [
      {
        "name": "Lauren Bell",
        "hcp": 9
      },
      {
        "name": "Hannah Cruz",
        "hcp": 14
      },
      {
        "name": "Megan Ross",
        "hcp": 16
      },
      {
        "name": "Claire Wood",
        "hcp": 21
      }
    ]
  }
];

export function getCourse(courseId) {
  return WW_COURSES[courseId] || WW_COURSES.westwynd;
}

export function playsLikeYards(yards, teeElevFt, greenElevFt) {
  if (yards == null) return null;
  if (teeElevFt == null || greenElevFt == null) return yards;
  const delta = Math.round((greenElevFt - teeElevFt) / 3);
  return yards + delta;
}
