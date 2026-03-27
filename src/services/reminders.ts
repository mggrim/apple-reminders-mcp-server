/**
 * Service for interacting with Apple Reminders via AppleScript
 */

import { executeAppleScriptFile, ensureRemindersRunning } from './applescript.js';
import { parseDate, toAppleScriptDate, toAppleScriptAllDayDate, mapPriority } from './dateUtils.js';
import {
  ReminderItem,
  ReminderList,
  ReminderAccount,
  CreateReminderOptions,
  UpdateReminderOptions,
  ListRemindersOptions,
  CreateListOptions,
  UpdateListOptions,
} from '../types.js';

/**
 * Parse a reminder from AppleScript output
 */
function parseReminder(reminderText: string): ReminderItem | null {
  const lines = reminderText.split('\n');
  const data: Record<string, string> = {};

  for (const line of lines) {
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const key = line.substring(0, colonIndex);
      const value = line.substring(colonIndex + 1);
      data[key] = value;
    }
  }

  if (!data.ID || !data.NAME) {
    return null;
  }

  return {
    id: data.ID,
    name: data.NAME,
    body: data.BODY && data.BODY !== 'missing value' ? data.BODY : undefined,
    dueDate: data.DUE_DATE && data.DUE_DATE !== 'missing value' ? new Date(data.DUE_DATE) : undefined,
    alldayDueDate: data.ALLDAY_DUE_DATE && data.ALLDAY_DUE_DATE !== 'missing value' ? new Date(data.ALLDAY_DUE_DATE) : undefined,
    remindMeDate: data.REMIND_ME_DATE && data.REMIND_ME_DATE !== 'missing value' ? new Date(data.REMIND_ME_DATE) : undefined,
    priority: parseInt(data.PRIORITY || '0'),
    completed: data.COMPLETED === 'true',
    completionDate: data.COMPLETION_DATE && data.COMPLETION_DATE !== 'missing value' ? new Date(data.COMPLETION_DATE) : undefined,
    flagged: data.FLAGGED === 'true',
    creationDate: new Date(data.CREATION_DATE || Date.now()),
    modificationDate: new Date(data.MODIFICATION_DATE || Date.now()),
    listId: data.LIST_ID || '',
    listName: data.LIST_NAME || '',
  };
}

/**
 * Parse multiple reminders from AppleScript output
 */
function parseReminders(output: string): ReminderItem[] {
  const reminders: ReminderItem[] = [];
  const reminderBlocks = output.split('REMINDER_START\n').filter(block => block.includes('REMINDER_END'));

  for (const block of reminderBlocks) {
    const reminderText = block.substring(0, block.indexOf('REMINDER_END'));
    const reminder = parseReminder(reminderText);
    if (reminder) {
      reminders.push(reminder);
    }
  }

  return reminders;
}

/**
 * List/search reminders with filters
 */
export async function listReminders(options: ListRemindersOptions = {}): Promise<ReminderItem[]> {
  await ensureRemindersRunning();

  const { listName, completed, flagged, priority, query, limit = 50 } = options;

  // Build a 'whose' clause for server-side filtering (much faster than iterating)
  const whoseClauses: string[] = [];
  if (completed !== undefined) {
    whoseClauses.push(`completed is ${completed}`);
  }
  if (flagged !== undefined) {
    whoseClauses.push(`flagged is ${flagged}`);
  }
  if (priority !== undefined) {
    whoseClauses.push(`priority is ${priority}`);
  }
  if (query) {
    const escapedQuery = query.replace(/"/g, '\\"');
    whoseClauses.push(`name contains "${escapedQuery}"`);
  }

  const whoseClause = whoseClauses.length > 0 ? ` whose ${whoseClauses.join(' and ')}` : '';
  // The filter expression used inline with each property batch extraction.
  // "name of (reminders of aList whose ...)" extracts all names in ONE IPC call,
  // vs iterating reminders and doing "name of aReminder" per item (one IPC each).
  const filterExpr = `(reminders of aList${whoseClause})`;

  let script = `
tell application "Reminders"
  set output to ""
  set reminderCount to 0
`;

  // Get target lists
  if (listName) {
    script += `  set targetLists to {list "${listName.replace(/"/g, '\\"')}"}\n`;
  } else {
    script += `  set targetLists to every list\n`;
  }

  script += `
  repeat with aList in targetLists
    set lName to name of aList
    set lId to id of aList
    set theIds to id of ${filterExpr}
    set theNames to name of ${filterExpr}
    set theBodies to body of ${filterExpr}
    set theDueDates to due date of ${filterExpr}
    set theAlldayDueDates to allday due date of ${filterExpr}
    set theRemindMeDates to remind me date of ${filterExpr}
    set thePriorities to priority of ${filterExpr}
    set theCompleted to completed of ${filterExpr}
    set theCompletionDates to completion date of ${filterExpr}
    set theFlagged to flagged of ${filterExpr}
    set theCreationDates to creation date of ${filterExpr}
    set theModificationDates to modification date of ${filterExpr}

    if (count of theIds) is 0 then
    else
      set maxI to count of theIds
      if maxI > (${limit} - reminderCount) then set maxI to (${limit} - reminderCount)

      repeat with i from 1 to maxI
        set output to output & "REMINDER_START\\n"
        set output to output & "ID:" & (item i of theIds) & "\\n"
        set output to output & "NAME:" & (item i of theNames) & "\\n"
        set output to output & "BODY:" & (item i of theBodies) & "\\n"
        set output to output & "DUE_DATE:" & (item i of theDueDates) & "\\n"
        set output to output & "ALLDAY_DUE_DATE:" & (item i of theAlldayDueDates) & "\\n"
        set output to output & "REMIND_ME_DATE:" & (item i of theRemindMeDates) & "\\n"
        set output to output & "PRIORITY:" & (item i of thePriorities) & "\\n"
        set output to output & "COMPLETED:" & (item i of theCompleted) & "\\n"
        set output to output & "COMPLETION_DATE:" & (item i of theCompletionDates) & "\\n"
        set output to output & "FLAGGED:" & (item i of theFlagged) & "\\n"
        set output to output & "CREATION_DATE:" & (item i of theCreationDates) & "\\n"
        set output to output & "MODIFICATION_DATE:" & (item i of theModificationDates) & "\\n"
        set output to output & "LIST_ID:" & lId & "\\n"
        set output to output & "LIST_NAME:" & lName & "\\n"
        set output to output & "REMINDER_END\\n"

        set reminderCount to reminderCount + 1
      end repeat
    end if
    if reminderCount ≥ ${limit} then exit repeat
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  return parseReminders(result);
}

/**
 * Get a specific reminder by ID
 */
export async function getReminderById(id: string): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"

  set output to "REMINDER_START\\n"
  set output to output & "ID:" & id of targetReminder & "\\n"
  set output to output & "NAME:" & name of targetReminder & "\\n"

  set reminderBody to body of targetReminder
  if reminderBody is not missing value then
    set output to output & "BODY:" & reminderBody & "\\n"
  else
    set output to output & "BODY:missing value\\n"
  end if

  set reminderDueDate to due date of targetReminder
  if reminderDueDate is not missing value then
    set output to output & "DUE_DATE:" & reminderDueDate & "\\n"
  else
    set output to output & "DUE_DATE:missing value\\n"
  end if

  set reminderAlldayDueDate to allday due date of targetReminder
  if reminderAlldayDueDate is not missing value then
    set output to output & "ALLDAY_DUE_DATE:" & reminderAlldayDueDate & "\\n"
  else
    set output to output & "ALLDAY_DUE_DATE:missing value\\n"
  end if

  set reminderRemindMeDate to remind me date of targetReminder
  if reminderRemindMeDate is not missing value then
    set output to output & "REMIND_ME_DATE:" & reminderRemindMeDate & "\\n"
  else
    set output to output & "REMIND_ME_DATE:missing value\\n"
  end if

  set output to output & "PRIORITY:" & priority of targetReminder & "\\n"
  set output to output & "COMPLETED:" & completed of targetReminder & "\\n"

  set reminderCompletionDate to completion date of targetReminder
  if reminderCompletionDate is not missing value then
    set output to output & "COMPLETION_DATE:" & reminderCompletionDate & "\\n"
  else
    set output to output & "COMPLETION_DATE:missing value\\n"
  end if

  set output to output & "FLAGGED:" & flagged of targetReminder & "\\n"
  set output to output & "CREATION_DATE:" & creation date of targetReminder & "\\n"
  set output to output & "MODIFICATION_DATE:" & modification date of targetReminder & "\\n"
  set output to output & "LIST_ID:" & id of container of targetReminder & "\\n"
  set output to output & "LIST_NAME:" & name of container of targetReminder & "\\n"
  set output to output & "REMINDER_END\\n"

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const reminders = parseReminders(result);

  if (reminders.length === 0) {
    throw new Error(`Reminder not found: ${id}`);
  }

  return reminders[0];
}

/**
 * Create a new reminder
 */
export async function createReminder(options: CreateReminderOptions): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const { name, listName, body, dueDate, alldayDueDate, priority = 0, flagged = false, remindMeDate } = options;

  const priorityNum = mapPriority(priority);
  const parsedDueDate = dueDate ? parseDate(dueDate) : null;
  const parsedAlldayDueDate = alldayDueDate ? parseDate(alldayDueDate) : null;
  const parsedRemindMeDate = remindMeDate ? parseDate(remindMeDate) : null;

  let script = `
tell application "Reminders"
`;

  if (listName) {
    script += `  set targetList to list "${listName.replace(/"/g, '\\"')}"\n`;
  } else {
    script += `  set targetList to default list\n`;
  }

  script += `  tell targetList
    set newReminder to make new reminder with properties {¬
      name:"${name.replace(/"/g, '\\"')}", ¬
      priority:${priorityNum}, ¬
      flagged:${flagged}¬
`;

  if (body) {
    script += `, ¬
      body:"${body.replace(/"/g, '\\"')}"¬
`;
  }

  if (parsedDueDate) {
    script += `, ¬
      due date:date "${toAppleScriptDate(parsedDueDate)}"¬
`;
  }

  if (parsedAlldayDueDate) {
    script += `, ¬
      allday due date:date "${toAppleScriptAllDayDate(parsedAlldayDueDate)}"¬
`;
  }

  if (parsedRemindMeDate) {
    script += `, ¬
      remind me date:date "${toAppleScriptDate(parsedRemindMeDate)}"¬
`;
  }

  script += `}
  end tell

  return id of newReminder
end tell
`;

  const reminderId = await executeAppleScriptFile(script);
  return getReminderById(reminderId);
}

/**
 * Update an existing reminder
 */
export async function updateReminder(id: string, updates: UpdateReminderOptions): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const { name, body, dueDate, alldayDueDate, priority, flagged, remindMeDate, completed } = updates;

  let script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"

`;

  if (name !== undefined) {
    script += `  set name of targetReminder to "${name.replace(/"/g, '\\"')}"\n`;
  }

  if (body !== undefined) {
    if (body === null) {
      script += `  set body of targetReminder to missing value\n`;
    } else {
      script += `  set body of targetReminder to "${body.replace(/"/g, '\\"')}"\n`;
    }
  }

  if (priority !== undefined) {
    const priorityNum = mapPriority(priority);
    script += `  set priority of targetReminder to ${priorityNum}\n`;
  }

  if (flagged !== undefined) {
    script += `  set flagged of targetReminder to ${flagged}\n`;
  }

  if (completed !== undefined) {
    script += `  set completed of targetReminder to ${completed}\n`;
    if (completed) {
      script += `  set completion date of targetReminder to current date\n`;
    } else {
      script += `  set completion date of targetReminder to missing value\n`;
    }
  }

  if (dueDate !== undefined) {
    if (dueDate === null) {
      script += `  set due date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(dueDate);
      if (parsedDate) {
        script += `  set due date of targetReminder to date "${toAppleScriptDate(parsedDate)}"\n`;
      }
    }
  }

  if (alldayDueDate !== undefined) {
    if (alldayDueDate === null) {
      script += `  set allday due date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(alldayDueDate);
      if (parsedDate) {
        script += `  set allday due date of targetReminder to date "${toAppleScriptAllDayDate(parsedDate)}"\n`;
      }
    }
  }

  if (remindMeDate !== undefined) {
    if (remindMeDate === null) {
      script += `  set remind me date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(remindMeDate);
      if (parsedDate) {
        script += `  set remind me date of targetReminder to date "${toAppleScriptDate(parsedDate)}"\n`;
      }
    }
  }

  script += `end tell\n`;

  await executeAppleScriptFile(script);
  return getReminderById(id);
}

/**
 * Delete a reminder
 */
export async function deleteReminder(id: string): Promise<boolean> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"
  delete targetReminder
  return "success"
end tell
`;

  await executeAppleScriptFile(script);
  return true;
}

/**
 * Mark a reminder as complete or incomplete
 */
export async function completeReminder(id: string, completed: boolean): Promise<ReminderItem> {
  return updateReminder(id, { completed });
}

/**
 * Move a reminder to a different list
 */
export async function moveReminder(id: string, targetListName: string): Promise<ReminderItem> {
  await ensureRemindersRunning();

  // Get the reminder details first
  const reminder = await getReminderById(id);

  // Create a new reminder in the target list with the same properties
  const newReminder = await createReminder({
    name: reminder.name,
    listName: targetListName,
    body: reminder.body,
    dueDate: reminder.dueDate,
    alldayDueDate: reminder.alldayDueDate,
    priority: reminder.priority,
    flagged: reminder.flagged,
    remindMeDate: reminder.remindMeDate,
  });

  // If the original was completed, mark the new one as completed
  if (reminder.completed) {
    await updateReminder(newReminder.id, { completed: true });
  }

  // Delete the original
  await deleteReminder(id);

  return getReminderById(newReminder.id);
}

/**
 * List all reminder lists
 */
export async function listLists(): Promise<ReminderList[]> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set output to ""

  repeat with anAccount in every account
    set accountId to id of anAccount
    set accountName to name of anAccount

    repeat with aList in every list of anAccount
      set listId to id of aList
      set listName to name of aList
      set listColor to color of aList
      set listEmblem to emblem of aList

      set totalCount to count of reminders of aList
      set incompleteCount to count of (reminders of aList whose completed is false)

      set output to output & "LIST_START\\n"
      set output to output & "ID:" & listId & "\\n"
      set output to output & "NAME:" & listName & "\\n"

      if listColor is not missing value then
        set output to output & "COLOR:" & listColor & "\\n"
      else
        set output to output & "COLOR:missing value\\n"
      end if

      if listEmblem is not missing value then
        set output to output & "EMBLEM:" & listEmblem & "\\n"
      else
        set output to output & "EMBLEM:missing value\\n"
      end if

      set output to output & "ACCOUNT_ID:" & accountId & "\\n"
      set output to output & "ACCOUNT_NAME:" & accountName & "\\n"
      set output to output & "REMINDER_COUNT:" & totalCount & "\\n"
      set output to output & "INCOMPLETE_COUNT:" & incompleteCount & "\\n"
      set output to output & "LIST_END\\n"
    end repeat
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const lists: ReminderList[] = [];
  const listBlocks = result.split('LIST_START\n').filter(block => block.includes('LIST_END'));

  for (const block of listBlocks) {
    const listText = block.substring(0, block.indexOf('LIST_END'));
    const lines = listText.split('\n');
    const data: Record<string, string> = {};

    for (const line of lines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.substring(0, colonIndex);
        const value = line.substring(colonIndex + 1);
        data[key] = value;
      }
    }

    if (data.ID && data.NAME) {
      lists.push({
        id: data.ID,
        name: data.NAME,
        color: data.COLOR && data.COLOR !== 'missing value' ? data.COLOR : undefined,
        emblem: data.EMBLEM && data.EMBLEM !== 'missing value' ? data.EMBLEM : undefined,
        accountId: data.ACCOUNT_ID || '',
        accountName: data.ACCOUNT_NAME || '',
        reminderCount: parseInt(data.REMINDER_COUNT || '0'),
        incompleteCount: parseInt(data.INCOMPLETE_COUNT || '0'),
      });
    }
  }

  return lists;
}

/**
 * Get a specific list by name
 */
export async function getListByName(name: string): Promise<ReminderList> {
  const lists = await listLists();
  const list = lists.find(l => l.name === name);

  if (!list) {
    throw new Error(`List not found: ${name}`);
  }

  return list;
}

/**
 * Create a new list
 */
export async function createList(options: CreateListOptions): Promise<ReminderList> {
  await ensureRemindersRunning();

  const { name, color, emblem } = options;

  let script = `
tell application "Reminders"
  tell default account
    set newList to make new list with properties {name:"${name.replace(/"/g, '\\"')}"}
`;

  if (color) {
    script += `    set color of newList to "${color.replace(/"/g, '\\"')}"\n`;
  }

  if (emblem) {
    script += `    set emblem of newList to "${emblem.replace(/"/g, '\\"')}"\n`;
  }

  script += `    return name of newList
  end tell
end tell
`;

  await executeAppleScriptFile(script);
  return getListByName(name);
}

/**
 * Update a list's properties
 */
export async function updateList(name: string, updates: UpdateListOptions): Promise<ReminderList> {
  await ensureRemindersRunning();

  const { newName, color, emblem } = updates;

  let script = `
tell application "Reminders"
  set targetList to list "${name.replace(/"/g, '\\"')}"

`;

  if (newName !== undefined) {
    script += `  set name of targetList to "${newName.replace(/"/g, '\\"')}"\n`;
  }

  if (color !== undefined) {
    script += `  set color of targetList to "${color.replace(/"/g, '\\"')}"\n`;
  }

  if (emblem !== undefined) {
    script += `  set emblem of targetList to "${emblem.replace(/"/g, '\\"')}"\n`;
  }

  script += `  return name of targetList
end tell
`;

  const resultName = await executeAppleScriptFile(script);
  return getListByName(resultName);
}

/**
 * Delete a list
 */
export async function deleteList(name: string): Promise<boolean> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetList to list "${name.replace(/"/g, '\\"')}"
  delete targetList
  return "success"
end tell
`;

  await executeAppleScriptFile(script);
  return true;
}

/**
 * Get overdue reminders
 */
export async function getOverdueReminders(): Promise<ReminderItem[]> {
  const allReminders = await listReminders({ completed: false });
  const now = new Date();

  return allReminders.filter(reminder => {
    const dueDate = reminder.dueDate || reminder.alldayDueDate;
    return dueDate && dueDate < now;
  });
}

/**
 * Get reminders due today
 */
export async function getTodayReminders(): Promise<ReminderItem[]> {
  const allReminders = await listReminders({ completed: false });
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  return allReminders.filter(reminder => {
    const dueDate = reminder.dueDate || reminder.alldayDueDate;
    return dueDate && dueDate >= startOfDay && dueDate < endOfDay;
  });
}

/**
 * List all accounts
 */
export async function listAccounts(): Promise<ReminderAccount[]> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set output to ""

  repeat with anAccount in every account
    set accountId to id of anAccount
    set accountName to name of anAccount
    set listCount to count of lists of anAccount

    set output to output & "ACCOUNT_START\\n"
    set output to output & "ID:" & accountId & "\\n"
    set output to output & "NAME:" & accountName & "\\n"
    set output to output & "LIST_COUNT:" & listCount & "\\n"
    set output to output & "ACCOUNT_END\\n"
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const accounts: ReminderAccount[] = [];
  const accountBlocks = result.split('ACCOUNT_START\n').filter(block => block.includes('ACCOUNT_END'));

  for (const block of accountBlocks) {
    const accountText = block.substring(0, block.indexOf('ACCOUNT_END'));
    const lines = accountText.split('\n');
    const data: Record<string, string> = {};

    for (const line of lines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.substring(0, colonIndex);
        const value = line.substring(colonIndex + 1);
        data[key] = value;
      }
    }

    if (data.ID && data.NAME) {
      accounts.push({
        id: data.ID,
        name: data.NAME,
        listCount: parseInt(data.LIST_COUNT || '0'),
      });
    }
  }

  return accounts;
}

/**
 * Show a reminder in the Reminders app
 */
export async function showReminder(id: string): Promise<void> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"
  show targetReminder
  activate
end tell
`;

  await executeAppleScriptFile(script);
}
