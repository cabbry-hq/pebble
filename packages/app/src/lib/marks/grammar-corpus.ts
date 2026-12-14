/**
 * Ordinary, correct sentences of the kind people write in messages and mail.
 * None should get a grammar Mark: grammar.test.ts lints them all with the
 * real Harper, so a rule that starts misfiring on everyday writing shows up.
 */
export const CORRECT = `
I was there yesterday.
We were there yesterday.
They were there last week.
You were there yesterday.
I was there today.
I'll be there tomorrow.
We were there today.
I was there tonight.
We lived there years ago.
I was there yesterday morning.
Is anyone there?
I'll be there at five.
There was a problem with the build.
Their house is near the park.
I went there with my brother.
Were you there when it happened?
I left my keys over there.
I got there early and waited.
He's been working there since 2019.
She moved there after college.
I'm meeting them there at noon.
Put the box over there, please.
There's a good chance it will rain.
Nobody was there.
Every one of them passed the test.
I checked every one of the boxes.
Everyone was there.
It's been a long day, so I'm heading home.
Thanks for the update, I'll take a look tomorrow.
Can you send me the file when you get a chance?
Let me know if you have any questions.
I think we should move the meeting to Friday.
The kids are playing outside in the garden.
We need to buy milk, eggs and bread.
I'm not sure what time the train leaves.
She has lived here for ten years.
He doesn't like coffee, but he loves tea.
Please review the attached document before the call.
I could have done it better.
Whose turn is it to cook dinner?
Who's coming to the party on Saturday?
They're going to be late again.
I'd rather walk than take the bus.
We've already discussed this.
Have you seen my glasses anywhere?
The weather was nicer than expected.
I'm looking forward to seeing you.
Each student has a locker.
None of us knew the answer.
If I had known, I would have called.
Then we went home.
It costs more than I thought.
Your idea is better than mine.
You're right about that.
Its color faded in the sun.
The new policy will affect everyone.
Everyone except John came.
I'll get back to you tomorrow.
That was too much for me.
I'm sorry for the late reply.
Happy birthday! Hope you have a great day.
Hey, are you free this afternoon?
Could you pick up the kids from school today?
We're out of coffee again.
I'll call you back in five minutes.
The restaurant was fully booked, so we ate at home.
I've attached the slides from yesterday's presentation.
Our office will be closed on Monday for the holiday.
Would you mind closing the window?
It's not as easy as it looks.
I'm so tired that I can barely keep my eyes open.
The more you practice, the better you get.
Neither of the options works for me.
A lot of people came to the event.
She's better at math than I am.
I hope everything goes well with the move.
This is the best pizza I've ever had.
It took me three hours to get home.
Does anyone know how to fix this?
I'm going to bed early tonight.
Thank you so much for your help!
How was your weekend?
He lent me his car for the day.
They were there for hours.
`
  .trim()
  .split("\n");
