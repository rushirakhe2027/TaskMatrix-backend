const Project = require("../models/Project");
const Board = require("../models/Board");
const Task = require("../models/Task");
const Notification = require("../models/Notification");
const { getMatchedDeveloperNamesForUser } = require("../constants/developers");
const {
  updateUserRevenue,
  buildDeveloperProjectFilter,
} = require("../utils/projectHelpers");
const { ACADEMIC_STAGES, isValidHttpUrl } = require("../utils/studentHelpers");
const { sendStudentPortalUpdateEmail } = require("../utils/mailer");

exports.createProject = async (req, res) => {
  try {
    const project = await Project.create({
      name: req.body.name,
      description: req.body.description,
      price: req.body.price || 0,
      paidAmount: req.body.paidAmount || 0,
      category: req.body.category || "Other",
      deadline: req.body.deadline,
      owner: req.user._id,
      members: [{ user: req.user._id, role: "admin" }],
    });

    // Update user revenue stats
    await updateUserRevenue(req.user._id);

    // Create a default board for the project
    await Board.create({
      name: "Main Board",
      project: project._id,
      columns: [
        { title: "To Do", order: 1 },
        { title: "In Progress", order: 2 },
        { title: "Done", order: 3 },
      ],
    });

    res.status(201).json({ status: "success", data: { project } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.getAllProjects = async (req, res) => {
  try {
    const filter = buildDeveloperProjectFilter(req.user);
    const projects = await Project.find({
      ...filter,
      status: { $ne: "deleted" },
    })
      .populate("owner", "name email avatar photo")
      .populate("members.user", "name email avatar photo");

    // Backfill membership/ownership if a canonical developer signed up after student intake
    const matchedDevNames = getMatchedDeveloperNamesForUser(req.user.name);
    if (matchedDevNames.length > 0 && projects.length > 0) {
      let ownerBackfilled = false;
      for (const project of projects) {
        let modified = false;
        const alreadyMember = project.members?.some(
          (m) => (m.user?._id || m.user)?.toString() === req.user._id.toString(),
        );
        const matchesAssigned = project.assignedDevelopers?.some((d) =>
          matchedDevNames.includes(d.name),
        );
        if (matchesAssigned && !alreadyMember) {
          project.members.push({ user: req.user._id, role: "admin" });
          modified = true;
        }
        if (
          !project.owner &&
          project.assignedDevelopers?.[0]?.name &&
          matchedDevNames.includes(project.assignedDevelopers[0].name)
        ) {
          project.owner = req.user._id;
          modified = true;
          ownerBackfilled = true;
        }
        if (modified) {
          await project.save();
          await project.populate("owner", "name email avatar photo");
          await project.populate("members.user", "name email avatar photo");
        }
      }
      if (ownerBackfilled) {
        await updateUserRevenue(req.user._id);
      }
    }

    if (!projects || projects.length === 0) {
      return res.status(200).json({
        status: "success",
        results: 0,
        data: { projects: [] },
      });
    }

    const projectIds = projects.map((p) => p._id);
    const allTasks = await Task.find({
      project: { $in: projectIds },
    }).select("project status");

    const projectsWithStats = projects.map((project) => {
      const projectObj = project.toObject();
      const projectTasks = allTasks.filter(
        (t) => t.project?.toString() === project._id.toString(),
      );

      projectObj.totalTasks = projectTasks.length;
      projectObj.completedTasks = projectTasks.filter(
        (t) => t.status === "done",
      ).length;

      return projectObj;
    });

    res.status(200).json({
      status: "success",
      results: projectsWithStats.length,
      data: { projects: projectsWithStats },
    });
  } catch (err) {
    console.error("GET ALL PROJECTS ERROR:", err);
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.getProject = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate("members.user", "name email avatar")
      .populate("owner", "name email avatar");

    if (!project) return res.status(404).json({ message: "Project not found" });

    const tasks = await Task.find({ project: project._id }).select("status");
    const projectObj = project.toObject();
    projectObj.totalTasks = tasks.length;
    projectObj.completedTasks = tasks.filter((t) => t.status === "done").length;

    res.status(200).json({ status: "success", data: { project: projectObj } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.updateProject = async (req, res) => {
  try {
    const project = await Project.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    })
      .populate("owner", "name email avatar")
      .populate("members.user", "name email avatar");

    if (!project) return res.status(404).json({ message: "Project not found" });

    // Update revenue stats if price or paidAmount changed
    if (req.body.price !== undefined || req.body.paidAmount !== undefined) {
      await updateUserRevenue(project.owner);
    }

    res.status(200).json({ status: "success", data: { project } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.deleteProject = async (req, res) => {
  try {
    const project = await Project.findByIdAndUpdate(req.params.id, {
      status: "deleted",
    });

    if (!project) return res.status(404).json({ message: "Project not found" });

    await updateUserRevenue(project.owner || req.user._id);

    try {
      await Notification.deleteMany({ "relatedResource.resourceId": project._id });
    } catch (notifyErr) {
      console.error("Notification cleanup error (non-fatal):", notifyErr.message);
    }

    res.status(204).json({ status: "success", data: null });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.addMilestone = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    project.milestones.push({ text: req.body.text });
    await project.save();

    res.status(200).json({ status: "success", data: { project } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.updateMilestone = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    const milestone = project.milestones.id(req.params.milestoneId);
    if (!milestone)
      return res.status(404).json({ message: "Milestone not found" });

    if (req.body.completed !== undefined)
      milestone.completed = req.body.completed;
    if (req.body.text) milestone.text = req.body.text;

    await project.save();

    res.status(200).json({ status: "success", data: { project } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.addAttachment = async (req, res) => {
  try {
    if (!req.file)
      return res.status(400).json({ message: "Please upload a file" });

    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    const attachment = {
      name: req.file.originalname,
      url: `http://localhost:5000/attachments/${req.file.filename}`,
      fileType: req.file.mimetype,
      uploadedBy: req.user._id,
    };

    project.attachments.push(attachment);
    await project.save();

    res.status(200).json({ status: "success", data: { project } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

const VALID_STAGE_IDS = new Set(ACADEMIC_STAGES.map((s) => s.id));
const VALID_REQUEST_STATUSES = new Set(["pending", "reviewed", "in_progress", "completed", "extra_scope"]);

const loadProjectWithCounts = async (projectId) => {
  const populatedProject = await Project.findById(projectId)
    .populate("members.user", "name email avatar")
    .populate("owner", "name email avatar");
  const tasks = await Task.find({ project: projectId }).select("status");
  const projectObj = populatedProject.toObject();
  projectObj.totalTasks = tasks.length;
  projectObj.completedTasks = tasks.filter((t) => t.status === "done").length;
  return projectObj;
};

exports.addStudentUpdate = async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    const message = String(req.body.message || "").trim();
    const stage = String(req.body.stage || "").trim();
    const notifyByEmail = Boolean(req.body.notifyByEmail);

    if (!title || !message) {
      return res.status(400).json({ message: "Update title and message are required" });
    }
    if (stage && !VALID_STAGE_IDS.has(stage)) {
      return res.status(400).json({ message: "Invalid academic stage" });
    }

    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    if (stage) {
      project.academicStage = stage;
    }

    project.studentUpdates.push({
      title,
      message,
      stage: stage || project.academicStage || "registered",
      authorName: req.user?.name || "R Tech Team",
    });

    await project.save();

    let emailNotification = { configured: false, sentTo: [] };
    if (notifyByEmail && project.studentGroup?.length > 0) {
      try {
        const stageObj = ACADEMIC_STAGES.find((s) => s.id === (stage || project.academicStage));
        emailNotification = await sendStudentPortalUpdateEmail({
          project,
          recipientEmails: project.studentGroup.map((s) => s.email),
          heading: "New Progress Update",
          title,
          message,
          stageLabel: stageObj?.label || "",
        });
      } catch (mailErr) {
        console.error("STUDENT UPDATE MAIL ERROR:", mailErr.message);
      }
    }

    const projectObj = await loadProjectWithCounts(project._id);
    res.status(200).json({
      status: "success",
      data: { project: projectObj, emailNotification },
    });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.updateStudentRequest = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    const requestEntry =
      project.studentRequests.id(req.params.requestId) ||
      project.studentRequests.find(
        (entry) => String(entry._id) === String(req.params.requestId)
      );
    if (!requestEntry) {
      return res.status(404).json({ message: "Student request not found" });
    }

    const updateFields = {};
    let nextStatus = requestEntry.status;
    let nextReply = requestEntry.developerReply || "";

    if (req.body.status !== undefined) {
      if (!VALID_REQUEST_STATUSES.has(req.body.status)) {
        return res.status(400).json({ message: "Invalid request status" });
      }
      nextStatus = req.body.status;
      updateFields["studentRequests.$.status"] = nextStatus;
    }

    if (req.body.developerReply !== undefined) {
      nextReply = String(req.body.developerReply || "").trim();
      updateFields["studentRequests.$.developerReply"] = nextReply;
      updateFields["studentRequests.$.repliedByName"] = req.user?.name || "R Tech Team";
      updateFields["studentRequests.$.repliedAt"] = new Date();

      // Automatically mark as reviewed when a reply is saved and status was still pending
      if (nextReply && nextStatus === "pending") {
        nextStatus = "reviewed";
        updateFields["studentRequests.$.status"] = "reviewed";
      }
    }

    if (Object.keys(updateFields).length > 0) {
      await Project.updateOne(
        { _id: project._id, "studentRequests._id": requestEntry._id },
        { $set: updateFields }
      );
    }

    let emailNotification = { configured: false, sentTo: [] };
    if (req.body.notifyByEmail && project.studentGroup?.length > 0) {
      try {
        emailNotification = await sendStudentPortalUpdateEmail({
          project,
          recipientEmails: project.studentGroup.map((s) => s.email),
          heading: `Request Status: ${nextStatus.replace("_", " ").toUpperCase()}`,
          title: `Re: ${requestEntry.subject}`,
          message:
            nextReply ||
            `Your request status was updated to ${nextStatus.replace("_", " ")}.`,
        });
      } catch (mailErr) {
        console.error("STUDENT REQUEST REPLY MAIL ERROR:", mailErr.message);
      }
    }

    const projectObj = await loadProjectWithCounts(project._id);
    res.status(200).json({
      status: "success",
      data: { project: projectObj, emailNotification },
    });
  } catch (err) {
    console.error("UPDATE STUDENT REQUEST ERROR:", err);
    res.status(400).json({ status: "fail", message: err.message });
  }
};

exports.updateDeliverables = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: "Project not found" });

    if (req.body.academicStage !== undefined) {
      if (!VALID_STAGE_IDS.has(req.body.academicStage)) {
        return res.status(400).json({ message: "Invalid academic stage" });
      }
      project.academicStage = req.body.academicStage;
    }

    const nextDeliverables = {
      liveDemoUrl: String(req.body.liveDemoUrl ?? project.deliverables?.liveDemoUrl ?? "").trim(),
      githubUrl: String(req.body.githubUrl ?? project.deliverables?.githubUrl ?? "").trim(),
      docsUrl: String(req.body.docsUrl ?? project.deliverables?.docsUrl ?? "").trim(),
      videoUrl: String(req.body.videoUrl ?? project.deliverables?.videoUrl ?? "").trim(),
      unlockCodeAfterFullPayment:
        req.body.unlockCodeAfterFullPayment !== undefined
          ? Boolean(req.body.unlockCodeAfterFullPayment)
          : project.deliverables?.unlockCodeAfterFullPayment !== false,
    };

    const urlFields = [
      ["Live Demo URL", nextDeliverables.liveDemoUrl],
      ["GitHub URL", nextDeliverables.githubUrl],
      ["Docs / PPT URL", nextDeliverables.docsUrl],
      ["Demo Video URL", nextDeliverables.videoUrl],
    ];
    for (const [label, urlVal] of urlFields) {
      if (!isValidHttpUrl(urlVal)) {
        return res.status(400).json({ message: `${label} must start with http:// or https://` });
      }
    }

    project.deliverables = nextDeliverables;
    await project.save();

    const projectObj = await loadProjectWithCounts(project._id);
    res.status(200).json({ status: "success", data: { project: projectObj } });
  } catch (err) {
    res.status(400).json({ status: "fail", message: err.message });
  }
};
