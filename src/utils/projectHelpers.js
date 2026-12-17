const Project = require('../models/Project');
const User = require('../models/User');
const { getMatchedDeveloperNamesForUser } = require('../constants/developers');

const updateUserRevenue = async (userId) => {
    if (!userId) return;
    const projects = await Project.find({
        owner: userId,
        status: { $ne: 'deleted' },
    });
    let total = 0;
    let received = 0;

    projects.forEach((p) => {
        total += p.price || 0;
        received += p.paidAmount || 0;
    });

    await User.findByIdAndUpdate(userId, {
        totalRevenue: total,
        receivedRevenue: received,
        remainingRevenue: total - received,
    });
};

const buildDeveloperProjectFilter = (user) => {
    const orClauses = [{ owner: user._id }, { 'members.user': user._id }];
    const matchedNames = getMatchedDeveloperNamesForUser(user.name);
    if (matchedNames.length > 0) {
        orClauses.push({ 'assignedDevelopers.name': { $in: matchedNames } });
    }
    return { $or: orClauses };
};

module.exports = {
    updateUserRevenue,
    buildDeveloperProjectFilter,
};
