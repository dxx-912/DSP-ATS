import "server-only";

// The chapter's actives, copied from the public site on 2026-12-16. Test cycles use
// these names for their actives. Update both lists after each initiation or election:
// https://www.ucladsp.com/actives and https://www.ucladsp.com/leadership
// Names only. Do not add emails, phone numbers or anything else that is not public.

// The newest class. Its members are the NIBs (new initiates).
export const NIB_CLASS = "Beta Lambda";

const CLASSES: Record<string, string[]> = {
  "Beta Delta": [
    "Apurv Gupta",
    "Brandi Burnell",
    "Christina Ahn",
    "Hayden Selvakumar",
    "Kristen Yu",
    "Len Moran",
    "Loki Cheema",
    "Sara Tatke",
    "Yuji Fukuda",
  ],
  "Beta Epsilon": [
    "Aidan Choi",
    "Alice Lee",
    "Dlency Zheng",
    "Joseph Yi",
    "Kayla Kim",
    "Manav Bedi",
    "Nikolas Marmershteyn",
    "Ramona Pyke",
    "Samuel Oh",
    "Shelley Weng",
    "Yuvraj Chadha",
  ],
  "Beta Zeta": [
    "Andrew Jin",
    "Cameron Loh",
    "Chloe Kang",
    "Dome Srithong",
    "Dylan Loh",
    "Hana Ton",
    "Isaiah Bordador",
    "Megan Ng",
    "Nelson Zhao",
    "Vlad Plyushchenko",
  ],
  "Beta Eta": [
    "Alain Izawa",
    "Brenda Nguyen",
    "Evan Hsu",
    "Hugo Hiramatsu",
    "Jeffrey Chang",
    "Jun Moon",
    "Melissa Shi",
    "Nikhil Mummalaneni",
    "Paul Thomsak",
    "Rebecca Chang",
    "Ryan Chao",
    "Ryan Chia",
    "Taey Traisorat",
    "Veronica Yang",
  ],
  "Beta Theta": [
    "Aarnav Yedla",
    "Aaron Knibbe",
    "Carys Wilson",
    "Jasmin Kwon",
    "Lawrence Jia",
    "Mili Shah",
    "Nikhil Vijay",
    "Vikram Dawar",
  ],
  "Beta Kappa": [
    "Aaron Teng",
    "Daniel Xing",
    "Eleanor Lee",
    "Iris Zeng",
    "Jin Kim",
    "Kelly Hu",
    "Kenneth Lee",
    "Kevin Yang",
    "Kiera Wang",
    "Kijoo Song",
    "Sahil Reddy",
    "Yujin Baik",
  ],
  "Beta Lambda": [
    "Ashley Chang",
    "Caroline Wang",
    "Claudia Do",
    "Evelyn Paik",
    "Frank Wang",
    "George Pang",
    "Inesh Kumaravel",
    "James Liu",
    "Joshua Niu",
    "Kevin Liu",
    "King California",
    "Lina Chung",
    "Neria Abbimutt",
    "Salaj Bajaj",
    "Zoe Lai",
  ],
};

// Executive board only, in the order the site lists it.
const EBOARD: Record<string, string> = {
  "Ryan Chao": "President",
  "Daniel Xing": "Executive Vice President",
  "Vikram Dawar": "Senior Vice President",
  "Dylan Loh": "VP Pledge Education",
  "Andrew Jin": "VP Pledge Education",
  "Cameron Loh": "VP Pledge Education",
  "Nikhil Vijay": "Chancellor",
};

export type RosterActive = { name: string; className: string; nib: boolean; position: string | null };

export const ROSTER: RosterActive[] = Object.entries(CLASSES).flatMap(([className, names]) =>
  names.map((name) => ({ name, className, nib: className === NIB_CLASS, position: EBOARD[name] ?? null })),
);

export const EBOARD_ACTIVES: RosterActive[] = Object.keys(EBOARD).map((name) => ROSTER.find((a) => a.name === name)!);
