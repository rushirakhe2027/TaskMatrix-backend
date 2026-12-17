const DEVELOPERS = [
    { id: 'rushikesh-rakhe', name: 'RUSHIKESH RAKHE', role: 'Lead Developer' },
    { id: 'pratik-gaikwad', name: 'PRATIK GAIKWAD', role: 'Developer' },
    { id: 'prem-sawant', name: 'PREM SAWANT', role: 'Developer' },
    { id: 'sumit-gaikwad', name: 'SUMIT GAIKWAD', role: 'Developer' },
];

const PROJECT_DOMAINS = [
    'Web Development',
    'AI / ML',
    'Mobile App',
    'IoT / Hardware',
    'Blockchain',
    'Cybersecurity',
    'Data Science',
    'Design',
    'Development',
    'Research',
    'Other',
];

const ACADEMIC_BRANCHES = [
    'Computer Science (CSE)',
    'Information Technology (IT)',
    'AI & Data Science (AIDS)',
    'Electronics & Telecom (ENTC)',
    'Mechanical Engineering',
    'Civil Engineering',
    'Electrical Engineering',
    'MCA / BCA',
    'Other',
];

const ACADEMIC_YEARS = [
    'Final Year (BE / B.Tech)',
    'Third Year (TE)',
    'Second Year (SE)',
    'Diploma Final Year',
    'M.Tech / MCA',
    'Other',
];

const PAYMENT_MODES = ['UPI', 'Cash', 'Bank Transfer', 'Pending', 'Other'];

const tokenizeName = (value = '') =>
    String(value)
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

const nameMatchesDeveloper = (userName, canonicalDeveloperName) => {
    const userTokens = tokenizeName(userName);
    const devTokens = tokenizeName(canonicalDeveloperName);
    if (!userTokens.length || !devTokens.length) return false;
    return devTokens.every((token) => userTokens.includes(token));
};

const findMatchingDeveloperUser = (canonicalDeveloperName, users = []) =>
    users.find((u) => nameMatchesDeveloper(u.name, canonicalDeveloperName)) || null;

const getMatchedDeveloperNamesForUser = (userName) =>
    DEVELOPERS.filter((dev) => nameMatchesDeveloper(userName, dev.name)).map((dev) => dev.name);

module.exports = {
    DEVELOPERS,
    PROJECT_DOMAINS,
    ACADEMIC_BRANCHES,
    ACADEMIC_YEARS,
    PAYMENT_MODES,
    nameMatchesDeveloper,
    findMatchingDeveloperUser,
    getMatchedDeveloperNamesForUser,
};
