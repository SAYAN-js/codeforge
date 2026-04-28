let skillScore = 0;
let currentTask = 0;
let completedTasks = new Set();
let taskStatuses = {};
let difficultyFilter = "all";
let taskTimers = {};
let timerIntervalId = null;
let taskAttempts = {};
let currentView = "workspace";
let taskCommits = {}; // Stores last commit for each task

const STORAGE_KEY = "codeforge-progress-v1";
const TASK_STATUS = {
  PENDING: "pending",
  IN_PROGRESS: "in-progress",
  COMPLETED: "completed"
};
const TARGET_SECONDS_BY_DIFFICULTY = {
  Beginner: 300,
  Intermediate: 480,
  Advanced: 720
};
const EXECUTION_TIMEOUT_MS = 2000; // 2 seconds safety timeout

const tasks = [
  {
    id: "production-loop",
    difficulty: "Beginner",
    category: "loops",
    title: "BUG-1047: Inventory Sync Hanging",
    desc: "<b>Company:</b> LogiTrack Systems<br><b>Reporter:</b> Sarah (DevOps)<br><br>The inventory synchronization worker is hanging when processing batches. It seems to process the first item successfully but never moves to the second, eventually hitting the container's CPU limit. We need this fixed before the next batch run.",
    code: `/**
 * Batch processor for LogiTrack inventory sync.
 * Bug: Process hangs after first iteration.
 */
async function syncInventory(batchId) {
  const items = ["ITEM-A1", "ITEM-B2", "ITEM-C3"];
  let index = 0;
  let syncCount = 0;
  let safetyGuard = 0;

  console.log("Starting sync for batch: " + batchId);

  while (index < items.length) {
    // Logic for syncing individual item would go here
    syncCount++;
    
    // Safety guard to prevent infinite loop during local dev
    if (++safetyGuard > 100) {
      throw new Error("Batch sync timed out - infinite loop detected");
    }
  }

  console.log("Successfully synced " + syncCount + " items.");
}

syncInventory("BATCH_2024_04");`,
    hint: "Check if the loop counter 'index' is being updated inside the while block.",
    expectedOutput: "Starting sync for batch: BATCH_2024_04\nSuccessfully synced 3 items.\n"
  },
  {
    id: "login-api",
    difficulty: "Intermediate",
    category: "async",
    title: "BUG-2210: Auth Gateway Latency",
    desc: "<b>Company:</b> SecurePass ID<br><b>Reporter:</b> Mike (Frontend)<br><br>Users on slow connections are getting 'Login failed' even with correct passwords. It looks like our authentication handler is checking the 'active' status on the user object before the API has actually returned the data.",
    code: `/**
 * Authentication handler for SecurePass.
 * Bug: Racing condition in async flow.
 */
async function authenticate(email) {
  // Simulates an API call to the auth microservice
  function fetchUserProfile(email) {
    return Promise.resolve({
      email: email,
      role: "standard_user",
      isActive: true,
      lastLogin: new Date().toISOString()
    });
  }

  console.log("Initiating auth for: " + email);
  
  const userProfile = fetchUserProfile(email);

  // Validate user status
  if (userProfile.isActive) {
    console.log("Access granted for: " + userProfile.email);
  } else {
    console.log("Authentication failed: User inactive");
  }
}

authenticate("dev.test@securepass.io");`,
    hint: "The fetchUserProfile function returns a Promise. Use 'await' to wait for the profile before checking properties.",
    expectedOutput: "Initiating auth for: dev.test@securepass.io\nAccess granted for: dev.test@securepass.io\n"
  },
  {
    id: "null-company",
    difficulty: "Intermediate",
    category: "null safety",
    title: "BUG-892: Dashboard Crash for New Users",
    desc: "<b>Company:</b> TalentFlow CRM<br><b>Reporter:</b> Elena (Support)<br><br>The candidate profile dashboard crashes when viewing freelancers who haven't set up a company yet. The system expects a company object, but the database returns null for these users. We need a safe fallback to 'Independent' if the company is missing.",
    code: `/**
 * Candidate Profile Renderer for TalentFlow.
 * Bug: Null pointer exception when company is missing.
 */
const candidateData = {
  fullName: "Jordan Rivers",
  skills: ["JavaScript", "React"],
  currentEmployer: null // API returns null for freelancers
};

function generateProfileBadge(candidate) {
  console.log("Generating badge for: " + candidate.fullName);
  
  // Bug happens here when currentEmployer is null
  const orgName = candidate.currentEmployer.name;
  
  console.log("Organization: " + orgName);
}

generateProfileBadge(candidateData);`,
    hint: "Use optional chaining (?.) or a null check to handle the case where 'currentEmployer' is null. Fall back to the string 'Independent'.",
    expectedOutput: "Generating badge for: Jordan Rivers\nOrganization: Independent\n"
  },
  {
    id: "promise-handling",
    difficulty: "Advanced",
    category: "async",
    title: "Fix Promise Handling Issue",
    desc: "Ticket RELEASE-540: Deployment notifications are showing [object Promise] in Slack after the pipeline cleanup. The formatter is interpolating the pending promise instead of waiting for the deployment status.",
    code: `function getDeploymentStatus() {
  return Promise.resolve("deployed");
}

function postDeploymentMessage() {
  const status = getDeploymentStatus();
  console.log("Release status: " + status);
}

postDeploymentMessage();`,
    hint: "Make the message builder wait for getDeploymentStatus before logging the release status.",
    expectedOutput: "Release status: deployed\n"
  }
];

function setRunStatus(status) {
  const runStatus = document.getElementById("run-status");

  if (runStatus) {
    runStatus.innerText = status;
  }
}

function getProgressPercent() {
  return Math.round((completedTasks.size / tasks.length) * 100);
}

function formatTime(seconds) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  const paddedMins = String(mins).padStart(2, "0");
  const paddedSecs = String(secs).padStart(2, "0");

  if (hrs > 0) {
    return hrs + ":" + paddedMins + ":" + paddedSecs;
  }

  return paddedMins + ":" + paddedSecs;
}

function getVisibleTasks() {
  if (difficultyFilter === "all") {
    return tasks;
  }

  return tasks.filter(function(task) {
    return task.difficulty === difficultyFilter;
  });
}

function getTaskIndexById(taskId) {
  return tasks.findIndex(function(task) {
    return task.id === taskId;
  });
}

function syncCurrentTaskToFilter() {
  const visibleTasks = getVisibleTasks();
  const activeTask = tasks[currentTask];

  if (visibleTasks.length === 0) {
    currentTask = 0;
    return;
  }

  if (!activeTask || !visibleTasks.some(function(task) {
    return task.id === activeTask.id;
  })) {
    currentTask = getTaskIndexById(visibleTasks[0].id);
  }
}

function getCurrentTask() {
  syncCurrentTaskToFilter();
  return tasks[currentTask];
}

function isValidDifficultyFilter(value) {
  return value === "all" || ["Beginner", "Intermediate", "Advanced"].includes(value);
}

function getValidatedCompletedTasks(taskIds) {
  const availableTaskIds = new Set(tasks.map(function(task) {
    return task.id;
  }));

  return taskIds.filter(function(taskId) {
    return availableTaskIds.has(taskId);
  });
}

function getTaskStatus(taskId) {
  if (completedTasks.has(taskId)) {
    return TASK_STATUS.COMPLETED;
  }

  return taskStatuses[taskId] || TASK_STATUS.PENDING;
}

function getTaskStatusLabel(status) {
  if (status === TASK_STATUS.IN_PROGRESS) {
    return "In Progress";
  }

  if (status === TASK_STATUS.COMPLETED) {
    return "Completed";
  }

  return "Pending";
}

function getValidatedTaskStatuses(statuses) {
  const validatedStatuses = {};
  const availableTaskIds = new Set(tasks.map(function(task) {
    return task.id;
  }));

  if (!statuses || typeof statuses !== "object") {
    return validatedStatuses;
  }

  Object.keys(statuses).forEach(function(taskId) {
    const status = statuses[taskId];

    if (!availableTaskIds.has(taskId)) {
      return;
    }

    if (status === TASK_STATUS.COMPLETED) {
      completedTasks.add(taskId);
      validatedStatuses[taskId] = TASK_STATUS.COMPLETED;
    } else if (status === TASK_STATUS.IN_PROGRESS) {
      validatedStatuses[taskId] = TASK_STATUS.IN_PROGRESS;
    } else {
      validatedStatuses[taskId] = TASK_STATUS.PENDING;
    }
  });

  completedTasks.forEach(function(taskId) {
    if (availableTaskIds.has(taskId)) {
      validatedStatuses[taskId] = TASK_STATUS.COMPLETED;
    }
  });

  return validatedStatuses;
}

function getValidatedTaskTimers(timers) {
  const validatedTimers = {};
  const availableTaskIds = new Set(tasks.map(function(task) {
    return task.id;
  }));

  if (!timers || typeof timers !== "object") {
    return validatedTimers;
  }

  Object.keys(timers).forEach(function(taskId) {
    const timer = timers[taskId];

    if (!availableTaskIds.has(taskId) || !timer || typeof timer !== "object") {
      return;
    }

    const elapsedSeconds = Number(timer.elapsedSeconds);
    const startedAt = Number(timer.startedAt);

    validatedTimers[taskId] = {
      elapsedSeconds: Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0,
      startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null
    };
  });

  return validatedTimers;
}

function getValidatedTaskAttempts(attempts) {
  const validatedAttempts = {};
  const availableTaskIds = new Set(tasks.map(function(task) {
    return task.id;
  }));

  if (!attempts || typeof attempts !== "object") {
    return validatedAttempts;
  }

  Object.keys(attempts).forEach(function(taskId) {
    const attempt = attempts[taskId];

    if (!availableTaskIds.has(taskId) || !attempt || typeof attempt !== "object") {
      return;
    }

    const submissions = Number(attempt.submissions);
    const correctSubmissions = Number(attempt.correctSubmissions);

    validatedAttempts[taskId] = {
      submissions: Number.isFinite(submissions) && submissions > 0 ? submissions : 0,
      correctSubmissions: Number.isFinite(correctSubmissions) && correctSubmissions > 0 ? correctSubmissions : 0
    };
    validatedAttempts[taskId].correctSubmissions = Math.min(
      validatedAttempts[taskId].correctSubmissions,
      validatedAttempts[taskId].submissions
    );
  });

  return validatedAttempts;
}

function getTaskAttempt(taskId) {
  if (!taskAttempts[taskId]) {
    taskAttempts[taskId] = {
      submissions: 0,
      correctSubmissions: 0
    };
  }

  return taskAttempts[taskId];
}

function recordSubmission(taskId, isCorrect) {
  const attempt = getTaskAttempt(taskId);

  attempt.submissions++;

  if (isCorrect) {
    attempt.correctSubmissions++;
  }
}

function getTaskTimer(taskId) {
  if (!taskTimers[taskId]) {
    taskTimers[taskId] = {
      elapsedSeconds: 0,
      startedAt: null
    };
  }

  return taskTimers[taskId];
}

function getElapsedSeconds(taskId) {
  const timer = getTaskTimer(taskId);
  let elapsedSeconds = Number(timer.elapsedSeconds) || 0;

  if (timer.startedAt && getTaskStatus(taskId) === TASK_STATUS.IN_PROGRESS) {
    elapsedSeconds += Math.floor((Date.now() - timer.startedAt) / 1000);
  }

  return Math.max(0, elapsedSeconds);
}

function startTaskTimer(taskId) {
  const timer = getTaskTimer(taskId);

  if (!timer.startedAt && getTaskStatus(taskId) !== TASK_STATUS.COMPLETED) {
    timer.startedAt = Date.now();
  }
}

function stopTaskTimer(taskId) {
  const timer = getTaskTimer(taskId);
  const elapsedSeconds = Math.max(1, getElapsedSeconds(taskId));

  timer.elapsedSeconds = elapsedSeconds;
  timer.startedAt = null;

  return elapsedSeconds;
}

function getEfficiencyScore() {
  const timedCompletedTasks = Array.from(completedTasks).filter(function(taskId) {
    return getElapsedSeconds(taskId) > 0;
  });

  if (timedCompletedTasks.length === 0) {
    return 0;
  }

  const totalScore = timedCompletedTasks.reduce(function(score, taskId) {
    const task = tasks[getTaskIndexById(taskId)];
    const targetSeconds = TARGET_SECONDS_BY_DIFFICULTY[task.difficulty] || 300;
    const elapsedSeconds = Math.max(1, getElapsedSeconds(taskId));
    
    // Efficiency factor: 1.0 if on target, more if faster, less if slower. Cap at 1.5x.
    const timeFactor = Math.min(1.5, targetSeconds / elapsedSeconds);
    
    // Base efficiency is accuracy for that task (1 / submissions)
    const attempt = getTaskAttempt(taskId);
    const accuracyBase = attempt.submissions > 0 ? (1 / attempt.submissions) * 100 : 100;

    return score + Math.min(100, Math.round(accuracyBase * timeFactor));
  }, 0);

  return Math.round(totalScore / timedCompletedTasks.length);
}

function calculateSkillScore() {
  const accuracy = getDebuggingAccuracy();
  const efficiency = getEfficiencyScore();
  const completionRate = (completedTasks.size / tasks.length) * 100;

  // Weighted Score: 40% Completion, 30% Accuracy, 30% Efficiency
  const score = (completionRate * 0.4) + (accuracy * 0.3) + (efficiency * 0.3);
  return Math.round(score);
}

function getAttemptTotals() {
  let submissions = 0;
  let correctSubmissions = 0;

  tasks.forEach(function(task) {
    const attempt = getTaskAttempt(task.id);
    submissions += attempt.submissions;
    correctSubmissions += attempt.correctSubmissions;
  });

  if (submissions === 0 && completedTasks.size > 0) {
    submissions = completedTasks.size;
    correctSubmissions = completedTasks.size;
  }

  return {
    submissions: submissions,
    correctSubmissions: correctSubmissions
  };
}

function getDebuggingAccuracy() {
  const totals = getAttemptTotals();

  if (totals.submissions === 0) {
    return 0;
  }

  return Math.round((totals.correctSubmissions / totals.submissions) * 100);
}

function getAverageCompletedTime() {
  const completedTimes = Array.from(completedTasks)
    .map(getElapsedSeconds)
    .filter(function(seconds) {
      return seconds > 0;
    });

  if (completedTimes.length === 0) {
    return 0;
  }

  return Math.round(completedTimes.reduce(function(total, seconds) {
    return total + seconds;
  }, 0) / completedTimes.length);
}

function getCategoryStats() {
  const stats = {};

  tasks.forEach(function(task) {
    if (!stats[task.category]) {
      stats[task.category] = {
        name: task.category,
        total: 0,
        completed: 0,
        submissions: 0,
        correctSubmissions: 0,
        score: 0
      };
    }

    const stat = stats[task.category];
    const attempt = getTaskAttempt(task.id);

    stat.total++;
    stat.submissions += attempt.submissions;
    stat.correctSubmissions += attempt.correctSubmissions;

    if (completedTasks.has(task.id)) {
      stat.completed++;

      if (attempt.submissions === 0) {
        stat.submissions++;
        stat.correctSubmissions++;
      }
    }
  });

  return Object.values(stats).map(function(stat) {
    const completionRate = stat.total > 0 ? (stat.completed / stat.total) * 100 : 0;
    const accuracy = stat.submissions > 0 ? (stat.correctSubmissions / stat.submissions) * 100 : 0;

    stat.completionRate = Math.round(completionRate);
    stat.accuracy = Math.round(accuracy);
    stat.score = Math.round((completionRate * 0.6) + (accuracy * 0.4));

    return stat;
  });
}

function getPerformanceReport() {
  const categoryStats = getCategoryStats();
  const currentSkillScore = calculateSkillScore();
  const attempts = getAttemptTotals();
  
  const strengths = categoryStats
    .filter(function(stat) {
      return stat.score >= 70 && stat.completed > 0;
    })
    .sort(function(a, b) {
      return b.score - a.score;
    });
    
  const weaknesses = categoryStats
    .filter(function(stat) {
      return stat.score < 70;
    })
    .sort(function(a, b) {
      return a.score - b.score;
    });

  const strongestArea = strengths.length > 0 ? formatCategoryName(strengths[0].name) : "No clear strength yet";
  const weakestArea = weaknesses.length > 0 ? formatCategoryName(weaknesses[0].name) : "No clear weakness yet";
  const summary = completedTasks.size === 0
    ? "Start with your first task to build a clearer picture of your developer readiness."
    : "Your current profile shows strongest performance in " + strongestArea + ". The biggest growth area is " + weakestArea + ". Debugging accuracy is " + getDebuggingAccuracy() + "% across " + attempts.submissions + " attempts, with an average fix time of " + formatTime(getAverageCompletedTime()) + ".";

  return {
    skillScore: currentSkillScore,
    accuracy: getDebuggingAccuracy(),
    averageTime: getAverageCompletedTime(),
    efficiency: getEfficiencyScore(),
    attempts: attempts.submissions,
    completed: completedTasks.size,
    total: tasks.length,
    categoryStats: categoryStats,
    strengths: strengths,
    weaknesses: weaknesses,
    summary: summary
  };
}

function setTaskStatus(taskId, status) {
  taskStatuses[taskId] = status;

  if (status === TASK_STATUS.COMPLETED) {
    completedTasks.add(taskId);
  }
}

function loadProgress() {
  if (typeof localStorage === "undefined") {
    return;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));

    if (!saved) {
      return;
    }

    const savedTask = Number(saved.currentTask);
    const savedScore = Number(saved.skillScore);
    const savedCompletedTasks = Array.isArray(saved.completedTaskIds)
      ? getValidatedCompletedTasks(saved.completedTaskIds)
      : [];

    completedTasks = new Set(savedCompletedTasks);
    taskStatuses = getValidatedTaskStatuses(saved.taskStatuses);
    taskTimers = getValidatedTaskTimers(saved.taskTimers);
    taskAttempts = getValidatedTaskAttempts(saved.taskAttempts);
    difficultyFilter = isValidDifficultyFilter(saved.difficultyFilter)
      ? saved.difficultyFilter
      : "all";
    currentTask = Number.isInteger(savedTask)
      ? Math.min(Math.max(savedTask, 0), tasks.length - 1)
      : 0;
    syncCurrentTaskToFilter();
    skillScore = Number.isFinite(savedScore)
      ? Math.min(Math.max(savedScore, completedTasks.size), tasks.length)
      : completedTasks.size;

    Object.keys(taskStatuses).forEach(function(taskId) {
      if (taskStatuses[taskId] === TASK_STATUS.IN_PROGRESS && !getTaskTimer(taskId).startedAt) {
        startTaskTimer(taskId);
      }
    });
  } catch (err) {
    console.warn("Unable to load CodeForge progress:", err);
  }
}

function saveProgress() {
  if (typeof localStorage === "undefined") {
    return;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      skillScore: skillScore,
      currentTask: currentTask,
      difficultyFilter: difficultyFilter,
      completedTaskIds: Array.from(completedTasks),
      taskStatuses: taskStatuses,
      taskTimers: taskTimers,
      taskAttempts: taskAttempts,
      updatedAt: new Date().toISOString()
    }));
  } catch (err) {
    console.warn("Unable to save CodeForge progress:", err);
  }
}

function startTimerLoop() {
  if (timerIntervalId || typeof setInterval === "undefined") {
    return;
  }

  timerIntervalId = setInterval(updateProgressUI, 1000);

  if (typeof timerIntervalId.unref === "function") {
    timerIntervalId.unref();
  }
}

function updateProgressUI() {
  const progressPercent = getProgressPercent();
  const visibleTasks = getVisibleTasks();
  const activeTask = getCurrentTask();
  const taskStatus = getTaskStatus(activeTask.id);
  const taskStatusEl = document.getElementById("task-status");
  const startTaskBtn = document.getElementById("start-task-btn");
  const submitFixBtn = document.getElementById("submit-fix-btn");
  const difficultyTag = document.getElementById("difficulty-tag");
  const onboardingTip = document.getElementById("onboarding-tip");
  const elapsedSeconds = getElapsedSeconds(activeTask.id);
  const completedTime = completedTasks.has(activeTask.id) && elapsedSeconds > 0
    ? formatTime(elapsedSeconds)
    : "";

  const currentSkillScore = calculateSkillScore();
  document.getElementById("skill-score").innerText = currentSkillScore;
  document.getElementById("efficiency-score").innerText = getEfficiencyScore() + "%";
  document.getElementById("completed-count").innerText = completedTasks.size + "/" + tasks.length + " completed";
  document.getElementById("progress-percent").innerText = progressPercent + "%";
  document.getElementById("progress-fill").style.width = progressPercent + "%";
  document.getElementById("progress-bar").setAttribute("aria-valuenow", progressPercent);
  document.getElementById("difficulty-filter").value = difficultyFilter;
  document.getElementById("filtered-count").innerText = visibleTasks.length + (visibleTasks.length === 1 ? " task" : " tasks");
  difficultyTag.innerText = activeTask.difficulty;
  difficultyTag.className = "difficulty-tag " + activeTask.difficulty.toLowerCase();
  taskStatusEl.innerText = getTaskStatusLabel(taskStatus);
  taskStatusEl.className = "task-status " + taskStatus;
  startTaskBtn.disabled = taskStatus !== TASK_STATUS.PENDING;
  submitFixBtn.disabled = taskStatus === TASK_STATUS.PENDING;
  
  // Mentor buttons
  document.getElementById("give-hint-btn").disabled = taskStatus === TASK_STATUS.PENDING;
  document.getElementById("guide-step-btn").disabled = taskStatus === TASK_STATUS.PENDING;
  
  document.getElementById("task-timer").innerText = formatTime(elapsedSeconds);
  document.getElementById("time-taken").innerText = completedTime || (taskStatus === TASK_STATUS.IN_PROGRESS ? "In progress" : "Not completed");
  if (onboardingTip) {
    onboardingTip.classList.toggle("hidden", taskStatus !== TASK_STATUS.PENDING);
  }

  if (currentView === "dashboard") {
    renderDashboard();
  } else if (currentView === "recruiter") {
    renderRecruiterDashboard();
  }
  updateGitUI();
}

function getEditorElement() {
  const editor = document.getElementById("editor");

  if (!editor) {
    console.warn("[CodeForge] Editor element not found.");
  }

  return editor;
}

function getEditorContent() {
  const editor = getEditorElement();
  return editor ? editor.value : "";
}

function setEditorContent(content) {
  const editor = getEditorElement();

  if (editor) {
    editor.value = content;
  }
}

function loadTask() {
  const task = getCurrentTask();
  
  document.getElementById("title").innerText = task.title;
  document.getElementById("description").innerHTML = task.desc;
  document.getElementById("expected-output").innerText = task.expectedOutput.trimEnd();
  
  // Restore task work if commit exists, otherwise use default
  const code = taskCommits[task.id] || task.code;
  setEditorContent(code);
  
  // UX: Auto-focus editor and reset feedback
  setTimeout(() => {
    const editor = getEditorElement();

    if (editor && typeof editor.focus === "function") {
      editor.focus();
    }
  }, 100);

  document.getElementById("output").innerText = "";
  document.getElementById("code-review-container").classList.add("hidden");
  document.getElementById("mentor-response").classList.add("hidden");
  document.getElementById("git-diff-view").classList.add("hidden");
  document.getElementById("explain-mistake-btn").disabled = true;
  setRunStatus(getTaskStatus(task.id) === TASK_STATUS.IN_PROGRESS ? "In Progress" : "Ready");
  updateProgressUI();
  updateGitUI();
}

function setDifficultyFilter(value) {
  difficultyFilter = isValidDifficultyFilter(value) ? value : "all";
  syncCurrentTaskToFilter();
  loadTask();
  saveProgress();
}

function startTask() {
  const task = getCurrentTask();
  const onboardingTip = document.getElementById("onboarding-tip");

  if (getTaskStatus(task.id) !== TASK_STATUS.PENDING) {
    return;
  }

  if (onboardingTip) {
    onboardingTip.classList.add("hidden");
  }

  setTaskStatus(task.id, TASK_STATUS.IN_PROGRESS);
  startTaskTimer(task.id);
  setRunStatus("In Progress");
  updateProgressUI();
  saveProgress();
}

function submitFix() {
  return runCode();
}

function executeUserCode() {
  return runCode();
}

function nextTask() {
  const visibleTasks = getVisibleTasks();
  const activeTask = getCurrentTask();
  const visibleIndex = visibleTasks.findIndex(function(task) {
    return task.id === activeTask.id;
  });

  if (visibleIndex < visibleTasks.length - 1) {
    currentTask = getTaskIndexById(visibleTasks[visibleIndex + 1].id);
    loadTask();
    saveProgress();
  } else {
    const message = completedTasks.size === tasks.length
      ? "All tasks completed!"
      : "This is the final task for the selected difficulty.";
    alert(message);
    saveProgress();
  }
}

function escapeHTML(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatConsoleOutput(output) {
  return output.trimEnd() || "(no console output)";
}

function normalizeOutput(output) {
  if (!output) return "";
  return String(output)
    .split(/\r?\n/)
    .map(line => line.trimEnd())
    .filter(line => line.trim().length > 0)
    .join("\n")
    .trim();
}

function tokenizeOutput(output) {
  return String(output)
    .toLowerCase()
    .match(/[a-z0-9@._-]+/g) || [];
}

function validateOutput(actualOutput, expectedOutput) {
  const actualLines = String(actualOutput || "")
    .split(/\r?\n/)
    .map(line => line.trimEnd())
    .filter(line => line.trim().length > 0);
  
  const expectedLines = String(expectedOutput || "")
    .split(/\r?\n/)
    .map(line => line.trimEnd())
    .filter(line => line.trim().length > 0);

  // Exact line-by-line match
  const isExactMatch = actualLines.length === expectedLines.length && 
                       actualLines.every((line, i) => line === expectedLines[i]);

  if (isExactMatch) {
    return {
      status: "correct",
      score: 1,
      matchedTokens: []
    };
  }

  if (actualLines.length === 0) {
    return {
      status: "incorrect",
      score: 0,
      matchedTokens: []
    };
  }

  // Calculate partial score based on matched lines and tokens
  let matchedLineCount = 0;
  actualLines.forEach(line => {
    if (expectedLines.includes(line)) {
      matchedLineCount++;
    }
  });

  const expectedTokens = [...new Set(tokenizeOutput(expectedOutput))];
  const actualTokens = new Set(tokenizeOutput(actualOutput));
  const matchedTokens = expectedTokens.filter(token => actualTokens.has(token));
  
  const lineScore = expectedLines.length > 0 ? matchedLineCount / expectedLines.length : 0;
  const tokenScore = expectedTokens.length > 0 ? matchedTokens.length / expectedTokens.length : 0;
  
  // Use a combination of line and token matching for a "fairer" score
  const score = (lineScore * 0.7) + (tokenScore * 0.3);

  return {
    status: score >= 0.4 ? "partial" : "incorrect",
    score: score,
    matchedTokens: matchedTokens
  };
}

function hasIndexIncrement(code) {
  return /(\+\+index|index\+\+|index\s*\+=\s*1|index\s*=\s*index\s*\+\s*1)/.test(code);
}

function detectUnsafeRun(task, code) {
  const hasTrackedLoop = /while\s*\(\s*index\s*<\s*(items|invoices)\.length\s*\)/.test(code);

  if (task.id === "production-loop" && hasTrackedLoop && !hasIndexIncrement(code)) {
    return "CodeForge paused this run because it matches a known infinite-loop pattern. Your loop is not terminating due to an incorrect or missing increment/decrement.";
  }

  return "";
}

function explainErrorSummary(error) {
  const message = error.message || "";

  if (message.includes("Job stalled while processing invoices")) {
    return "The safety guard detected that the invoice loop kept running without finishing. This usually means the loop counter is not being updated.";
  }

  if (/Cannot read properties of (null|undefined)/.test(message)) {
    return "Your code tried to read a property from a value that is null or undefined. Add a guard, fallback value, or optional chaining before reading deeper properties.";
  }

  if (message.includes("toUpperCase")) {
    return "The code tried to call toUpperCase on a value that was not a string. In this task, that often means the mapper is reading the wrong property.";
  }

  if (error.name === "ReferenceError") {
    return "A variable or function name is being used before it exists. Check spelling and make sure it is declared in the right scope.";
  }

  if (error.name === "SyntaxError") {
    return "The JavaScript parser could not understand the code. Check brackets, parentheses, commas, and quote marks near your latest edit.";
  }

  return error.name + ": " + message;
}

function explainError(error) {
  if (!error) return null;
  const msg = error.message;
  
  if (msg.includes("is not defined")) {
    const varName = msg.split(" ")[0];
    return {
      what: `Variable "${varName}" is missing`,
      why: "The code is trying to use a variable that hasn't been declared or is outside the current scope.",
      hint: `Check if you misspelled "${varName}" or forgot to declare it using "const" or "let".`
    };
  }
  
  if (msg.includes("cannot read properties of null") || msg.includes("is null")) {
    return {
      what: "Null reference error",
      why: "You are trying to access a property (like .name or .id) on something that is currently null.",
      hint: "Use optional chaining (?.) or an 'if' check to ensure the object exists before accessing its properties."
    };
  }

  if (msg.includes("cannot read properties of undefined") || msg.includes("is undefined")) {
    return {
      what: "Undefined reference error",
      why: "The code is trying to access a property on an undefined variable. This often happens with arrays or API responses.",
      hint: "Check if the index you are accessing exists in the array, or if the API returned the data you expected."
    };
  }

  if (msg.includes("is not a function")) {
    return {
      what: "Type error: Not a function",
      why: "You are trying to call something as a function (using parentheses), but it's actually a different type (like a string or undefined).",
      hint: "Check if you are calling a property that doesn't exist, or if you forgot to initialize a variable as a function."
    };
  }

  return {
    what: "Runtime error",
    why: msg,
    hint: "Review the line where the error occurred and check for typos or logic gaps."
  };
}

function analyzeMistakes(task, code, output, error, unsafeRunMessage) {
  const insights = [];

  // 1. Infinite Loop / Timeout
  if (unsafeRunMessage || (error && error.message && error.message.includes("timed out"))) {
    insights.push({
      what: "Execution timed out",
      why: "The code took too long to run, which usually means a loop is stuck running forever.",
      hint: "Check your loop conditions. Ensure the loop counter or condition variable is being updated correctly inside the loop body."
    });
  }

  // 2. Array Indexing
  if (/\[\s*\d+\s*\]/.test(code)) {
    // Check if user is using 1-based indexing for common tasks
    if (code.includes("[1]") && task.expectedOutput.toLowerCase().includes("first")) {
      insights.push({
        what: "Potential off-by-one error",
        why: "Array indexing in JavaScript starts at 0, not 1.",
        hint: "To get the first element of an array, use index [0]. To get the second, use [1]."
      });
    }
  }

  // 3. Task-specific insights
  if (task.id === "login-api") {
    const missingAwait = /const\s+userProfile\s*=\s*fetchUserProfile\s*\(/.test(code) && !/await\s+fetchUserProfile/.test(code);
    if (missingAwait) {
      insights.push({
        what: "Async handling issue",
        why: "fetchUserProfile returns a Promise (a 'receipt' for data), not the data itself.",
        hint: "Use the 'await' keyword before calling fetchUserProfile to wait for the actual user data."
      });
    }
  }

  if (task.id === "null-company" && (output.includes("undefined") || (error && error.message.includes("null")))) {
    insights.push({
      what: "Unsafe property access",
      why: "The currentEmployer field is null for this candidate, causing the code to crash when reading currentEmployer.name.",
      hint: "Use optional chaining (candidate.currentEmployer?.name) or provide a fallback value like 'Independent'."
    });
  }

  return insights;
}

function buildFailureFeedback(task, code, output, error, unsafeRunMessage, validation) {
  const feedback = [];
  
  // Smart Insights
  const insights = analyzeMistakes(task, code, output, error, unsafeRunMessage);
  
  // Runtime Error Insight (if not already covered by analyzeMistakes)
  if (error && insights.length === 0) {
    const errorInsight = explainError(error);
    if (errorInsight) insights.push(errorInsight);
  }

  if (insights.length > 0) {
    insights.forEach(insight => {
      feedback.push({
        type: "smart",
        title: "Smart Insight",
        details: insight
      });
    });
  } else {
    // Fallback for general mismatch
    feedback.push({
      type: "error",
      title: "Output Mismatch",
      message: "Your code ran but didn't produce the expected results. Check the comparison below to see the differences."
    });
  }

  feedback.push({
    type: "hint",
    title: "Mentor Hint",
    message: task.hint
  });

  return feedback;
}

function getValidationLabel(validation) {
  if (!validation) {
    return "";
  }

  if (validation.status === "correct") {
    return "Match";
  }

  if (validation.status === "partial") {
    return "Partial match";
  }

  return "Mismatch";
}

function renderFeedback(outputEl, output, feedback, expectedOutput, validation) {
  const validationLabel = getValidationLabel(validation);
  const validationBadge = validationLabel
    ? '<span class="match-pill ' + validation.status + '">' + escapeHTML(validationLabel) + "</span>"
    : "";
  
  const feedbackHTML = feedback.map(function(item) {
    if (item.type === "smart") {
      return [
        '<div class="feedback-item smart">',
        '  <div class="smart-insight-header">',
        '    <span class="insight-icon">💡</span>',
        '    <strong>' + escapeHTML(item.details.what) + '</strong>',
        '  </div>',
        '  <div class="smart-insight-body">',
        '    <p class="insight-why"><strong>Why:</strong> ' + escapeHTML(item.details.why) + '</p>',
        '    <p class="insight-hint"><strong>Hint:</strong> ' + escapeHTML(item.details.hint) + '</p>',
        '  </div>',
        '</div>'
      ].join("");
    }
    return [
      '<div class="feedback-item ' + item.type + '">',
      "<strong>" + escapeHTML(item.title) + "</strong>",
      "<p>" + escapeHTML(item.message) + "</p>",
      "</div>"
    ].join("");
  }).join("");

  // Generate line-by-line comparison HTML
  const actualLines = String(output || "").split(/\r?\n/);
  const expectedLines = String(expectedOutput || "").split(/\r?\n/);
  
  // Normalized lines for matching logic
  const normActual = actualLines.map(l => l.trimEnd());
  const normExpected = expectedLines.map(l => l.trimEnd());

  const actualHTML = actualLines.map((line, i) => {
    const trimmed = line.trimEnd();
    const isMatched = normExpected.includes(trimmed);
    const className = trimmed.length === 0 ? "" : (isMatched ? "diff-line-match" : "diff-line-mismatch");
    return `<div class="${className}">${escapeHTML(line || " ")}</div>`;
  }).join("");

  const expectedHTML = expectedLines.map((line, i) => {
    const trimmed = line.trimEnd();
    const isMatched = normActual.includes(trimmed);
    const className = trimmed.length === 0 ? "" : (isMatched ? "diff-line-match" : "diff-line-missing");
    return `<div class="${className}">${escapeHTML(line || " ")}</div>`;
  }).join("");

  outputEl.innerHTML = [
    '<div class="console-output">',
    '<div class="comparison-heading">',
    '<span class="feedback-label">Expected vs Actual</span>',
    validationBadge,
    "</div>",
    '<div class="comparison-grid">',
    '<div class="comparison-card expected">',
    "<strong>Expected Output</strong>",
    "<pre>" + expectedHTML + "</pre>",
    "</div>",
    '<div class="comparison-card actual">',
    "<strong>Your Output</strong>",
    "<pre>" + actualHTML + "</pre>",
    "</div>",
    "</div>",
    "</div>",
    '<div class="feedback-stack">',
    feedbackHTML,
    "</div>"
  ].join("");
}

function formatCategoryName(category) {
  return category.replace(/\b\w/g, function(letter) {
    return letter.toUpperCase();
  });
}

function showWorkspace() {
  currentView = "workspace";
  const workspaceView = document.getElementById("workspace-view");
  const dashboardView = document.getElementById("dashboard-view");
  const recruiterView = document.getElementById("recruiter-view");
  const workspaceTab = document.getElementById("workspace-tab");
  const dashboardTab = document.getElementById("dashboard-tab");
  const recruiterTab = document.getElementById("recruiter-tab");

  if (workspaceView) workspaceView.classList.remove("hidden");
  if (dashboardView) dashboardView.classList.add("hidden");
  if (recruiterView) recruiterView.classList.add("hidden");
  if (workspaceTab) workspaceTab.classList.add("active");
  if (dashboardTab) dashboardTab.classList.remove("active");
  if (recruiterTab) recruiterTab.classList.remove("active");
}

function showDashboard() {
  currentView = "dashboard";
  const workspaceView = document.getElementById("workspace-view");
  const dashboardView = document.getElementById("dashboard-view");
  const recruiterView = document.getElementById("recruiter-view");
  const workspaceTab = document.getElementById("workspace-tab");
  const dashboardTab = document.getElementById("dashboard-tab");
  const recruiterTab = document.getElementById("recruiter-tab");

  if (workspaceView) workspaceView.classList.add("hidden");
  if (dashboardView) dashboardView.classList.remove("hidden");
  if (recruiterView) recruiterView.classList.add("hidden");
  if (workspaceTab) workspaceTab.classList.remove("active");
  if (dashboardTab) dashboardTab.classList.add("active");
  if (recruiterTab) recruiterTab.classList.remove("active");
  renderDashboard();
}

function showRecruiterDashboard() {
  currentView = "recruiter";
  const workspaceView = document.getElementById("workspace-view");
  const dashboardView = document.getElementById("dashboard-view");
  const recruiterView = document.getElementById("recruiter-view");
  const workspaceTab = document.getElementById("workspace-tab");
  const dashboardTab = document.getElementById("dashboard-tab");
  const recruiterTab = document.getElementById("recruiter-tab");

  if (workspaceView) workspaceView.classList.add("hidden");
  if (dashboardView) dashboardView.classList.add("hidden");
  if (recruiterView) recruiterView.classList.remove("hidden");
  if (workspaceTab) workspaceTab.classList.remove("active");
  if (dashboardTab) dashboardTab.classList.remove("active");
  if (recruiterTab) recruiterTab.classList.add("active");
  renderRecruiterDashboard();
}

function bindEventHandlers() {
  const bindings = [
    ["workspace-tab", "click", showWorkspace, "Workspace tab"],
    ["dashboard-tab", "click", showDashboard, "Skill Dashboard"],
    ["recruiter-tab", "click", showRecruiterDashboard, "Hiring Dashboard"],
    ["difficulty-filter", "change", function(event) {
      setDifficultyFilter(event.target.value);
    }, "Difficulty filter"],
    ["start-task-btn", "click", startTask, "Start Task"],
    ["next-task-btn", "click", nextTask, "Next Task"],
    ["explain-mistake-btn", "click", explainMistake, "Explain Mistake"],
    ["give-hint-btn", "click", giveHint, "Hint"],
    ["guide-step-btn", "click", guideStepByStep, "Guide Me"],
    ["submit-fix-btn", "click", executeUserCode, "Run"],
    ["git-commit-btn", "click", gitCommit, "Commit Fix"],
    ["git-diff-btn", "click", gitDiff, "View Changes"],
    ["git-revert-btn", "click", gitRevert, "Revert Code"],
    ["dashboard-back-btn", "click", showWorkspace, "Back to Workspace"],
    ["recruiter-back-btn", "click", showWorkspace, "Back to Workspace"]
  ];

  bindings.forEach(function(binding) {
    const element = document.getElementById(binding[0]);

    if (!element) {
      console.warn("[CodeForge] Missing element for binding:", binding[0]);
      return;
    }

    if (element.dataset.bound === "true") {
      return;
    }

    element.addEventListener(binding[1], function(event) {
      console.log("[CodeForge] " + binding[3] + " clicked");
      return binding[2](event);
    });
    element.dataset.bound = "true";
  });

  const diffView = document.getElementById("git-diff-view");

  if (diffView && diffView.dataset.bound !== "true") {
    diffView.addEventListener("click", function(event) {
      const closeButton = event.target.closest("#close-diff-btn");

      if (closeButton) {
        console.log("[CodeForge] Close Diff clicked");
        diffView.classList.add("hidden");
      }
    });
    diffView.dataset.bound = "true";
  }
}

function renderRecruiterDashboard() {
  const candidateGrid = document.getElementById("candidate-grid");
  
  // Dummy data for candidates
  const candidates = [
    { name: "Alex Rivera", skillScore: 92, completed: 5, accuracy: 95, timeTaken: "02:45", avatar: "AR" },
    { name: "Jordan Smith", skillScore: 78, completed: 4, accuracy: 82, timeTaken: "04:12", avatar: "JS" },
    { name: "Taylor Chen", skillScore: 45, completed: 2, accuracy: 65, timeTaken: "06:30", avatar: "TC" },
    { name: "Morgan Freeman", skillScore: 88, completed: 5, accuracy: 90, timeTaken: "03:15", avatar: "MF" },
    { name: "Casey Wright", skillScore: 62, completed: 3, accuracy: 72, timeTaken: "05:05", avatar: "CW" },
    { name: "Riley Jones", skillScore: 30, completed: 1, accuracy: 40, timeTaken: "08:20", avatar: "RJ" }
  ];

  candidateGrid.innerHTML = candidates.map(candidate => {
    let recommendation = "Beginner";
    let recClass = "beginner";
    
    if (candidate.skillScore >= 85 && candidate.accuracy >= 90) {
      recommendation = "Strong Candidate";
      recClass = "strong";
    } else if (candidate.skillScore >= 60 || candidate.accuracy >= 70) {
      recommendation = "Ready";
      recClass = "ready";
    }

    return `
      <div class="candidate-card">
        <div class="candidate-header">
          <div class="candidate-avatar">${candidate.avatar}</div>
          <div class="candidate-info">
            <h4>${candidate.name}</h4>
            <p>Software Engineer Intern</p>
          </div>
        </div>
        <div class="candidate-metrics">
          <div class="candidate-metric">
            <span>Skill Score</span>
            <strong>${candidate.skillScore}</strong>
          </div>
          <div class="candidate-metric">
            <span>Completed</span>
            <strong>${candidate.completed}</strong>
          </div>
          <div class="candidate-metric">
            <span>Accuracy</span>
            <strong>${candidate.accuracy}%</strong>
          </div>
          <div class="candidate-metric">
            <span>Time Taken</span>
            <strong>${candidate.timeTaken}</strong>
          </div>
        </div>
        <div class="hire-recommendation">
          <span>Recommendation</span>
          <div class="recommendation-tag ${recClass}">${recommendation}</div>
        </div>
      </div>
    `;
  }).join('');
}

function analyzeCode(code, taskId) {
  const reviews = [];
  const lines = code.split('\n');
  
  // Bad Practice: Using 'var'
  if (code.includes('var ')) {
    reviews.push({
      type: 'bad-practice',
      title: 'Avoid "var"',
      message: 'Use "let" or "const" instead of "var" for better block-scoping and to avoid hoisting issues.'
    });
  }

  // Bad Practice: Implicit Globals (simple check)
  lines.forEach((line, i) => {
    if (/^\s*\w+\s*=\s*[^=]/.test(line) && !line.includes('let ') && !line.includes('const ') && !line.includes('var ')) {
      // Very naive check, but useful for beginners
      if (!line.includes('this.') && !line.includes('window.')) {
        reviews.push({
          type: 'bad-practice',
          title: 'Potential Implicit Global',
          message: `Line ${i + 1}: Variable assignment without declaration. Ensure variables are declared with "let" or "const".`
        });
      }
    }
  });

  // Optimization: Console logs in production patterns
  if (code.includes('console.log') && taskId !== 'production-loop') {
    reviews.push({
      type: 'optimization',
      title: 'Remove Debugging Statements',
      message: 'Consider removing console.log statements before final submission to keep the production output clean.'
    });
  }

  // Optimization: While vs For/ForEach
  if (code.includes('while') && (code.includes('Array') || code.includes('['))) {
    reviews.push({
      type: 'optimization',
      title: 'Prefer Functional Iteration',
      message: 'When working with arrays, "forEach", "map", or "filter" are often more readable and less error-prone than "while" loops.'
    });
  }

  // Task specific reviews
  if (taskId === 'production-loop' && code.includes('guard')) {
    reviews.push({
      type: 'optimization',
      title: 'Clean Up Safety Guards',
      message: 'Once the logic is fixed, the safety "guard" variable might no longer be necessary for the core business logic.'
    });
  }

  if (taskId === 'login-api' && !code.includes('try') && code.includes('await')) {
    reviews.push({
      type: 'bad-practice',
      title: 'Missing Error Handling',
      message: 'When using "async/await", always wrap your code in a "try/catch" block to handle potential network errors or API failures.'
    });
  }

  return reviews;
}

function renderCodeReview(reviews, code) {
  const container = document.getElementById("code-review-container");
  if (!container) return;

  if (reviews.length === 0) {
    container.innerHTML = `
      <div class="feedback-item success">
        <strong>Perfect Score!</strong>
        <p>Your code follows best practices and is well-optimized.</p>
      </div>
    `;
    return;
  }

  const reviewsHTML = reviews.map(review => `
    <div class="feedback-item ${review.type === 'bad-practice' ? 'error' : 'warning'}">
      <strong>${escapeHTML(review.title)}</strong>
      <p>${escapeHTML(review.message)}</p>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="code-review-content">
      <div class="review-header">
        <span class="eyebrow">Automated Code Review</span>
        <h3>Suggested Improvements</h3>
      </div>
      <div class="review-code-display">
        <pre><code>${escapeHTML(code)}</code></pre>
      </div>
      <div class="feedback-stack">
        ${reviewsHTML}
      </div>
    </div>
  `;
}

// Mentor System Logic
const mentorData = {
  "production-loop": {
    steps: [
      "Identify the loop: Look at the <code>while</code> block starting at line 6.",
      "Check the exit condition: The loop runs while <code>index < invoices.length</code>.",
      "Find the increment: Is <code>index</code> being updated inside the loop?",
      "Fix it: Add <code>index++</code> at the end of the loop body."
    ],
    mistakeExplanation: "The safety guard (line 10) is triggering because the loop runs 10 times without finishing. This is because <code>index</code> never changes, so <code>index < invoices.length</code> is always true, creating an infinite loop."
  },
  "login-api": {
    steps: [
      "Locate the API call: Find <code>fetchUser(email)</code> on line 11.",
      "Identify the return type: <code>fetchUser</code> returns a <code>Promise</code>, not the user object directly.",
      "Wait for the data: Use the <code>await</code> keyword before the function call.",
      "Ensure safety: Wrap the logic in a <code>try/catch</code> block for production-grade code."
    ],
    mistakeExplanation: "You're checking <code>user.active</code> immediately, but <code>user</code> is currently a Promise. You need to wait for the promise to resolve into the actual user data before you can access its properties."
  },
  "array-mapping": {
    steps: [
      "Inspect the source data: Look at the <code>plans</code> array definition.",
      "Find the property names: Notice the objects use <code>name</code>, not <code>title</code>.",
      "Update the mapper: Change <code>plan.title</code> to <code>plan.name</code> inside the <code>map</code> function."
    ],
    mistakeExplanation: "JavaScript returns <code>undefined</code> when you try to access a property that doesn't exist. Since the objects have a <code>name</code> property, calling <code>.toUpperCase()</code> on <code>plan.title</code> (which is undefined) causes the error."
  },
  "null-company": {
    steps: [
      "Locate the risky access: Look at line 7 where <code>profile.company.name</code> is read.",
      "Check for null: Remember that <code>profile.company</code> can be <code>null</code>.",
      "Add a guard: Use optional chaining (<code>?.</code>) or a conditional (<code>if</code>) to check if company exists.",
      "Provide fallback: Use <code>|| 'Independent'</code> to handle the null case."
    ],
    mistakeExplanation: "The crash happens because <code>profile.company</code> is null for some users. You cannot read <code>.name</code> of null. You need to verify the company exists before looking deeper."
  },
  "promise-handling": {
    steps: [
      "Find the async call: Look at <code>getDeploymentStatus()</code> on line 6.",
      "Check the output: Notice that logging <code>status</code> directly shows <code>[object Promise]</code>.",
      "Wait for resolution: Add <code>await</code> before the call and make <code>postDeploymentMessage</code> an <code>async</code> function."
    ],
    mistakeExplanation: "You are trying to use the <code>status</code> value before it has arrived. Since <code>getDeploymentStatus</code> is asynchronous, <code>status</code> holds the 'promise' of a value, not the value itself."
  }
};

let lastRunError = null;

async function mentorSpeak(textHTML) {
  const responseEl = document.getElementById("mentor-response");
  const textEl = document.getElementById("mentor-text");
  const typingEl = responseEl.querySelector(".mentor-typing");

  responseEl.classList.remove("hidden");
  textEl.innerHTML = "";
  typingEl.classList.remove("hidden");

  // Simulate thinking/typing
  await new Promise(resolve => setTimeout(resolve, 800));

  typingEl.classList.add("hidden");
  textEl.innerHTML = textHTML;
}

function explainMistake() {
  const task = getCurrentTask();
  const data = mentorData[task.id];
  if (!data) return;

  mentorSpeak(`<p><strong>Mentor:</strong> ${data.mistakeExplanation}</p>`);
}

function giveHint() {
  const task = getCurrentTask();
  mentorSpeak(`<p><strong>Mentor's Hint:</strong> ${task.hint}</p>`);
}

function guideStepByStep() {
  const task = getCurrentTask();
  const data = mentorData[task.id];
  if (!data) return;

  const stepsHTML = `
    <p><strong>Step-by-Step Guide:</strong></p>
    <ul>
      ${data.steps.map(step => `<li>${step}</li>`).join('')}
    </ul>
  `;
  mentorSpeak(stepsHTML);
}

function drawCompletionChart(report) {
  const canvas = document.getElementById("completion-chart");

  if (!canvas || typeof canvas.getContext !== "function") {
    return;
  }

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.min(width, height) / 3;
  const completedRatio = report.total > 0 ? report.completed / report.total : 0;
  const endAngle = (-Math.PI / 2) + (Math.PI * 2 * completedRatio);

  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 24;
  ctx.strokeStyle = "#2b3542";
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#7bd88f";
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, -Math.PI / 2, endAngle);
  ctx.stroke();

  ctx.fillStyle = "#d7dde5";
  ctx.font = "700 28px Segoe UI";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(report.completed + "/" + report.total, centerX, centerY - 8);
  ctx.fillStyle = "#8996a6";
  ctx.font = "700 12px Segoe UI";
  ctx.fillText("completed", centerX, centerY + 22);
}

function drawCategoryChart(categoryStats) {
  const canvas = document.getElementById("category-chart");

  if (!canvas || typeof canvas.getContext !== "function") {
    return;
  }

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const left = 120;
  const right = 28;
  const barHeight = 24;
  const rowGap = 28;
  const startY = 36;
  const chartWidth = width - left - right;

  ctx.clearRect(0, 0, width, height);
  ctx.textBaseline = "middle";

  categoryStats.forEach(function(stat, index) {
    const y = startY + (index * (barHeight + rowGap));
    const fillWidth = Math.round(chartWidth * (stat.score / 100));

    ctx.fillStyle = "#8996a6";
    ctx.font = "700 13px Segoe UI";
    ctx.textAlign = "right";
    ctx.fillText(formatCategoryName(stat.name), left - 12, y + (barHeight / 2));

    ctx.fillStyle = "#1f2833";
    ctx.fillRect(left, y, chartWidth, barHeight);

    ctx.fillStyle = stat.score >= 70 ? "#7bd88f" : stat.score >= 40 ? "#f4c95d" : "#ff6b6b";
    ctx.fillRect(left, y, fillWidth, barHeight);

    ctx.fillStyle = "#d7dde5";
    ctx.font = "700 12px Segoe UI";
    ctx.textAlign = "left";
    ctx.fillText(stat.score + "%", left + chartWidth + 8, y + (barHeight / 2));
  });
}

function renderAreaList(elementId, items, type) {
  const list = document.getElementById(elementId);

  if (items.length === 0) {
    list.innerHTML = [
      '<div class="area-item ' + type + '">',
      "<strong>" + (type === "strength" ? "No clear strengths yet" : "No weak areas yet") + "</strong>",
      "<p>" + (type === "strength"
        ? "Complete more tasks to reveal the skills you are applying with confidence."
        : "Keep fixing issues to learn which areas need more practice.") + "</p>",
      "</div>"
    ].join("");
    return;
  }

  list.innerHTML = items.map(function(item) {
    const title = formatCategoryName(item.name);
    
    return [
      '<div class="area-item ' + type + '">',
      '  <div class="area-item-header">',
      '    <strong>' + escapeHTML(title) + '</strong>',
      '    <span class="area-score">' + item.score + '%</span>',
      '  </div>',
      '  <div class="area-item-stats">',
      '    <span>' + item.completed + '/' + item.total + ' fixed</span>',
      '    <span>' + item.accuracy + '% accuracy</span>',
      '  </div>',
      '  <div class="area-progress-track">',
      '    <div class="area-progress-fill" style="width: ' + item.score + '%"></div>',
      '  </div>',
      '</div>'
    ].join("");
  }).join("");
}

/**
 * Executes code in a sandboxed Web Worker with a timeout.
 * Returns a promise resolving with { output: string, error: Error|null, timedOut: boolean }
 */
function executeCodeSandboxed(code) {
  return new Promise((resolve) => {
    let output = "";
    let executionFinished = false;

    // Create a blob for the worker script
    const workerCode = [
      "self.onmessage = async function(e) {",
      "  const code = e.data.code;",
      "  const oldLog = console.log;",
      "  console.log = function(...args) {",
      "    self.postMessage({ type: 'log', content: args.map(String).join(' ') });",
      "  };",
      "",
      "  try {",
      "    // Wrap user code in an async IIFE to support await",
      "    await eval('(async () => { ' + code + ' })()');",
      "    self.postMessage({ type: 'finished' });",
      "  } catch (err) {",
      "    self.postMessage({ ",
      "      type: 'error', ",
      "      error: { message: err.message, name: err.name } ",
      "    });",
      "  } finally {",
      "    console.log = oldLog;",
      "  }",
      "};"
    ].join("\n");

    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const blobURL = URL.createObjectURL(blob);
    const worker = new Worker(blobURL);

    const timeoutId = setTimeout(function() {
      if (!executionFinished) {
        executionFinished = true;
        worker.terminate();
        URL.revokeObjectURL(blobURL);
        resolve({
          output: output + "\n[Execution timed out after " + (EXECUTION_TIMEOUT_MS / 1000) + "s]",
          error: new Error("Infinite loop or slow execution detected"),
          timedOut: true
        });
      }
    }, EXECUTION_TIMEOUT_MS);

    worker.onmessage = function(e) {
      if (executionFinished) return;

      const data = e.data;
      if (data.type === 'log') {
        output += data.content + "\n";
      } else if (data.type === 'finished') {
        executionFinished = true;
        clearTimeout(timeoutId);
        worker.terminate();
        URL.revokeObjectURL(blobURL);
        resolve({ output, error: null, timedOut: false });
      } else if (data.type === 'error') {
        executionFinished = true;
        clearTimeout(timeoutId);
        worker.terminate();
        URL.revokeObjectURL(blobURL);
        const errObj = new Error(data.error.message);
        errObj.name = data.error.name;
        resolve({ output, error: errObj, timedOut: false });
      }
    };

    worker.onerror = function(e) {
      if (!executionFinished) {
        executionFinished = true;
        clearTimeout(timeoutId);
        worker.terminate();
        URL.revokeObjectURL(blobURL);
        resolve({ output, error: new Error(e.message), timedOut: false });
      }
    };

    worker.postMessage({ code });
  });
}

function renderDashboard() {
  const report = getPerformanceReport();

  document.getElementById("report-skill-score").innerText = report.skillScore;
  document.getElementById("report-accuracy").innerText = report.accuracy + "%";
  document.getElementById("report-average-time").innerText = formatTime(report.averageTime);
  document.getElementById("report-attempts").innerText = report.attempts;
  document.getElementById("report-efficiency").innerText = report.efficiency + "%";
  document.getElementById("report-summary").innerText = report.summary;

  renderAreaList("strength-list", report.strengths, "strength");
  renderAreaList("weakness-list", report.weaknesses, "weak");
  drawCompletionChart(report);
  drawCategoryChart(report.categoryStats);
}

async function runCode() {
  const task = getCurrentTask();
  const code = getEditorContent();
  const expectedOutput = task.expectedOutput;
  const outputEl = document.getElementById("output");
  const runBtn = document.getElementById("submit-fix-btn");
  const unsafeRunMessage = detectUnsafeRun(task, code);
  let attemptRecorded = false;

  // UI state: Disable button and show loading
  if (runBtn) {
    runBtn.disabled = true;
    runBtn.innerHTML = '<span class="run-loading-spinner"></span>Running...';
  }
  
  // Clear previous output and feedback
  outputEl.classList.remove("shake", "success-glow", "error-highlight");
  outputEl.innerHTML = '<div class="console-output"><div class="loading-dots">Executing code</div></div>';
  document.getElementById("code-review-container").classList.add("hidden");
  document.getElementById("mentor-response").classList.add("hidden");

  function recordCurrentSubmission(isCorrect) {
    if (attemptRecorded) {
      return;
    }

    recordSubmission(task.id, isCorrect);
    attemptRecorded = true;
  }

  if (getTaskStatus(task.id) === TASK_STATUS.PENDING) {
    setTaskStatus(task.id, TASK_STATUS.IN_PROGRESS);
    startTaskTimer(task.id);
    updateProgressUI();
    saveProgress();
  }

  setRunStatus("Running");

  if (unsafeRunMessage) {
    recordCurrentSubmission(false);
    renderFeedback(outputEl, "", buildFailureFeedback(task, code, "", null, unsafeRunMessage, null), expectedOutput, null);
    setRunStatus("Needs Fix");
    saveProgress();
    
    // Reset button
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.innerHTML = "Fix the issue";
    }

    if (currentView === "dashboard") {
      renderDashboard();
    }
    return;
  }

  try {
    // Execute code in sandbox
    const { output, error, timedOut } = await executeCodeSandboxed(code);
    
    const validation = validateOutput(output, expectedOutput);

    if (error) {
      // Handle runtime errors or timeouts
      recordCurrentSubmission(false);
      renderFeedback(outputEl, output, buildFailureFeedback(task, code, output, error, timedOut ? "Execution timed out. Check for infinite loops." : "", validation), expectedOutput, validation);
      document.getElementById("explain-mistake-btn").disabled = false;
      setRunStatus(timedOut ? "Timeout" : "Error");
      
      // UI Feedback: Shake and highlight error
      outputEl.classList.add("shake", "error-highlight");
      setTimeout(() => outputEl.classList.remove("shake"), 500);
    } else if (validation.status === "correct") {
      // Handle success
      const alreadyCompleted = completedTasks.has(task.id);
      let elapsedSeconds = getElapsedSeconds(task.id);
      recordCurrentSubmission(true);

      if (!alreadyCompleted) {
        elapsedSeconds = stopTaskTimer(task.id);
        setTaskStatus(task.id, TASK_STATUS.COMPLETED);
      }

      updateProgressUI();
      saveProgress();
      renderFeedback(outputEl, output, [
        {
          type: "success",
          title: alreadyCompleted ? "Already completed" : "Correct",
          message: alreadyCompleted
            ? "This task was already completed, so your Skill Score stays the same. Your fix still matches the expected behavior."
            : "Nice fix. Your console output matches the expected behavior. Time taken: " + formatTime(elapsedSeconds) + "."
        }
      ], expectedOutput, validation);
      
      const reviews = analyzeCode(code, task.id);
      renderCodeReview(reviews, code);
      document.getElementById("code-review-container").classList.remove("hidden");
      document.getElementById("explain-mistake-btn").disabled = true;
      setRunStatus("Passed");

      // UI Feedback: Success glow
      outputEl.classList.add("success-glow");
      outputEl.classList.remove("error-highlight");
    } else {
      // Handle incorrect output
      recordCurrentSubmission(false);
      renderFeedback(outputEl, output, buildFailureFeedback(task, code, output, null, "", validation), expectedOutput, validation);
      document.getElementById("explain-mistake-btn").disabled = false;
      setRunStatus(validation.status === "partial" ? "Partial" : "Needs Fix");

      // UI Feedback: Shake and highlight error
      outputEl.classList.add("shake", "error-highlight");
      setTimeout(() => outputEl.classList.remove("shake"), 500);
    }

    saveProgress();
    if (currentView === "dashboard") {
      renderDashboard();
    }
  } catch (fatalErr) {
    console.error("Fatal execution error:", fatalErr);
    setRunStatus("Error");
  } finally {
    // Reset button state
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.innerHTML = "Fix the issue";
    }
  }
}

// Restore saved progress before loading the current task.
document.addEventListener("DOMContentLoaded", function() {
  console.log("[CodeForge] DOM ready");
  bindEventHandlers();
  loadProgress();
  loadTask();
  startTimerLoop();
});

// Git Simulation Logic
function updateGitUI() {
  const task = getCurrentTask();
  const commit = taskCommits[task.id];
  const diffBtn = document.getElementById("git-diff-btn");
  const revertBtn = document.getElementById("git-revert-btn");
  const branchEl = document.getElementById("git-branch");

  if (commit) {
    diffBtn.disabled = false;
    revertBtn.disabled = false;
    branchEl.innerText = "fix/issue-" + task.id.slice(0, 4);
  } else {
    diffBtn.disabled = true;
    revertBtn.disabled = true;
    branchEl.innerText = "main";
  }
}

function gitCommit() {
  const task = getCurrentTask();
  const code = getEditorContent();
  
  taskCommits[task.id] = code;
  
  // Visual feedback
  const commitBtn = document.getElementById("git-commit-btn");
  const originalText = commitBtn.innerText;
  commitBtn.innerText = "Committed! ✓";
  commitBtn.style.color = "var(--success)";
  
  setTimeout(() => {
    commitBtn.innerText = originalText;
    commitBtn.style.color = "";
    updateGitUI();
  }, 1500);

  // Hide diff if open
  document.getElementById("git-diff-view").classList.add("hidden");
}

function gitRevert() {
  const task = getCurrentTask();
  const commit = taskCommits[task.id];
  
  if (!commit) return;

  if (confirm("Are you sure you want to revert all changes to the last commit?")) {
    setEditorContent(commit);
    document.getElementById("git-diff-view").classList.add("hidden");
    
    // Visual feedback
    const revertBtn = document.getElementById("git-revert-btn");
    const originalText = revertBtn.innerText;
    revertBtn.innerText = "Reverted!";
    setTimeout(() => {
      revertBtn.innerText = originalText;
    }, 1500);
  }
}

function gitDiff() {
  const task = getCurrentTask();
  const lastCommit = taskCommits[task.id];
  const currentCode = getEditorContent();
  const diffView = document.getElementById("git-diff-view");

  if (!lastCommit) return;

  if (!diffView.classList.contains("hidden")) {
    diffView.classList.add("hidden");
    return;
  }

  const lastLines = lastCommit.split('\n');
  const currentLines = currentCode.split('\n');

  let diffHTML = `
    <div class="diff-container">
      <div class="diff-header">
        <span class="eyebrow">Local Changes</span>
        <button class="git-btn" id="close-diff-btn" type="button">Close Diff</button>
      </div>
      <div class="diff-grid">
        <div class="diff-side">
          <h4>Last Commit</h4>
          <pre>${lastLines.map((line, i) => {
            const isRemoved = !currentLines.includes(line);
            return `<span class="diff-line ${isRemoved ? 'diff-removed' : ''}">${escapeHTML(line)}</span>`;
          }).join('\n')}</pre>
        </div>
        <div class="diff-side">
          <h4>Working Directory</h4>
          <pre>${currentLines.map((line, i) => {
            const isAdded = !lastLines.includes(line);
            return `<span class="diff-line ${isAdded ? 'diff-added' : ''}">${escapeHTML(line)}</span>`;
          }).join('\n')}</pre>
        </div>
      </div>
    </div>
  `;

  diffView.innerHTML = diffHTML;
  diffView.classList.remove("hidden");
  
  // Scroll to feedback panel
  diffView.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.addEventListener("DOMContentLoaded", () => {

  // 👇 ALL NEW UI EFFECT CODE GOES HERE 👇
  const buttons = document.querySelectorAll("button");

buttons.forEach((btn) => {
  btn.addEventListener("mousemove", (e) => {
    const rect = btn.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;

    btn.style.transform = `translate(${x * 0.2}px, ${y * 0.2}px)`;
  });

  btn.addEventListener("mouseleave", () => {
    btn.style.transform = "translate(0,0)";
  });
});
const spotlight = document.createElement("div");
spotlight.style.position = "fixed";
spotlight.style.pointerEvents = "none";
spotlight.style.width = "300px";
spotlight.style.height = "300px";
spotlight.style.borderRadius = "50%";
spotlight.style.background = "radial-gradient(circle, rgba(88,166,255,0.12), transparent 60%)";
spotlight.style.transform = "translate(-50%, -50%)";
spotlight.style.zIndex = "0";

document.body.appendChild(spotlight);

document.addEventListener("mousemove", (e) => {
  spotlight.style.left = e.clientX + "px";
  spotlight.style.top = e.clientY + "px";
});
const views = document.querySelectorAll(".workspace, .dashboard-view");

views.forEach(view => {
  view.classList.add("animate-in");
});
});