const { object, json, fail, properties, COMPUTED, createRow } = require("./databaseService");

function questionsForForm(db, form) {
  const eligible = new Map(properties(db, form.database_id).filter(
    (property) => !COMPUTED.has(property.type) && !["relation", "person", "files"].includes(property.type)
  ).map((property) => [property.id, property]));
  return json(form.questions, []).flatMap((question) => {
    const property = eligible.get(question.propertyId);
    if (!property) return [];
    return [{ ...question, property: {
      id: property.id, name: question.label, type: property.type, is_title: property.is_title,
      config: { options: property.config?.options },
    } }];
  });
}
function submitForm(db, userId, form, cells) {
  if (!form.is_open) fail("This form is closed", 409);
  const questions = questionsForForm(db, form);
  if (!object(cells) || Object.keys(cells).some((id) => !questions.some((q) => q.propertyId === id)))
    fail("Unexpected answer");
  for (const question of questions) {
    const answer = cells[question.propertyId];
    if (question.required && (answer == null || (typeof answer === "string" && !answer.trim()) || (Array.isArray(answer) && !answer.length)))
      fail(`Answer required: ${question.label}`);
  }
  return createRow(db, userId, form.database_id, { cells });
}

module.exports = { questionsForForm, submitForm };
