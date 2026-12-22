const express = require("express");
const cors = require("cors"); /** ВЫДАЧА РАЗРЕШЕНИЙ НА РЕДИРЕКТ */
const app = express();

// Разрешаем CORS
app.use(cors());
// Чтобы парсить JSON в запросах
app.use(express.json());

let moves = [];

app.post("/move", (req, res) => {
  console.log("Текущий ход:", req.body.data);
  moves.push(req.body.data);
  // console.log("История иходов:", moves);
  res.json({ message: "Данные move", received: req.body });
});

app.get("/state", (req, res) => {
  console.log("Запрос истории");
  // console.log("История иходов:", moves);
  res.json(moves);
});

app.delete("/back", (req, res) => {
  console.log("Удаляем последних ход");
  // console.log("История иходов:", moves);
  moves.pop();
  res.status(200).send("OK");
});

app.delete("/clear", (req, res) => {
  console.log("Удаляем историю");
  // console.log("История иходов:", moves);
  moves = [];
  res.status(200).send("OK");
});

/*
app.post('/start', (req, res) => {
  console.log('Игра начата заново!');
  res.json({ message: 'Игра сброшена' });
});*/

app.listen(4000, () => {
  console.log("Сервер запущен на http://localhost:4000/");
});
