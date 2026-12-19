const { checkTask } = require("./ai-task");

const responses = [
  '{"title":"Test","priority":5}',
  '{"title":"Test","due":"2026-12-20","priority":5,"remind":null,"repeat":null}',
  '{"title":"Test","due":"2026-12-20","priority":2,"remind":"15:00","repeat":null}'
];

let success = false;

for (let i = 0; i < responses.length; i++) {
  console.log(`Attempt ${i + 1}/3`);

  const task = JSON.parse(responses[i]);
  const errors = checkTask(task);

  if (errors.length === 0) {
    console.log("VALIDATION PASSED");
    console.log("Successful on attempt:", i + 1);
    success = true;
    break;
  }

  console.log("VALIDATION FAILED:", errors);
}

if (!success) {
  console.log("All attempts failed.");
}